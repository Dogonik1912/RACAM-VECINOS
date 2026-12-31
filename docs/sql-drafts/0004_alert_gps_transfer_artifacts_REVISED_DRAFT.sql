-- EXPERIMENTAL TRANSFER ARTIFACT AUTHORIZATION — DO NOT APPLY.
-- Companion to M001/M002 drafts. PostgreSQL 17 disposable tests only.
-- Stores only IDs, hashes, versions and one-time claims; no descriptions, coordinates or bytes.
begin;

grant create on schema alert_gps_private to alert_gps_rpc_owner;

create table alert_gps_private.alert_transfer_grant_attachments (
  grant_id uuid not null references alert_gps_private.alert_transfer_grants(grant_id),
  attachment_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (grant_id, attachment_id)
);

create table alert_gps_private.alert_transfer_artifact_jti_claims (
  community_id uuid not null references alert_gps_private.alert_community_registry(id),
  jti text not null check (length(jti) between 16 and 256 and jti !~ '[^A-Za-z0-9_-]'),
  purpose text not null check (purpose in ('attachment_ticket','attachment_request','transfer_receipt')),
  grant_id uuid not null references alert_gps_private.alert_transfer_grants(grant_id),
  incident_id uuid not null,
  assignment_version bigint not null check (assignment_version > 0),
  attachment_id uuid,
  claimed_at timestamptz not null default now(),
  primary key (community_id, jti),
  check ((purpose in ('attachment_ticket','attachment_request') and attachment_id is not null)
      or (purpose='transfer_receipt' and attachment_id is null))
);

create table alert_gps_private.alert_transfer_receipts (
  receipt_id uuid primary key,
  grant_id uuid not null unique references alert_gps_private.alert_transfer_grants(grant_id),
  issuer_community_id uuid not null,
  destination_community_id uuid not null,
  incident_id uuid not null,
  assignment_version bigint not null check (assignment_version > 0),
  projection_sha256 bytea not null check (octet_length(projection_sha256)=32),
  received_at timestamptz not null,
  accepted_at timestamptz not null default now(),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_incidents(issuer_community_id, incident_id)
);

create table alert_gps_private.alert_transfer_receipt_attachments (
  receipt_id uuid not null references alert_gps_private.alert_transfer_receipts(receipt_id),
  attachment_id uuid not null,
  sha256 bytea not null check (octet_length(sha256)=32),
  primary key (receipt_id, attachment_id)
);

alter table alert_gps_private.alert_transfer_grant_attachments enable row level security;
alter table alert_gps_private.alert_transfer_grant_attachments force row level security;
alter table alert_gps_private.alert_transfer_artifact_jti_claims enable row level security;
alter table alert_gps_private.alert_transfer_artifact_jti_claims force row level security;
alter table alert_gps_private.alert_transfer_receipts enable row level security;
alter table alert_gps_private.alert_transfer_receipts force row level security;
alter table alert_gps_private.alert_transfer_receipt_attachments enable row level security;
alter table alert_gps_private.alert_transfer_receipt_attachments force row level security;

revoke all on alert_gps_private.alert_transfer_grant_attachments,
  alert_gps_private.alert_transfer_artifact_jti_claims,
  alert_gps_private.alert_transfer_receipts,
  alert_gps_private.alert_transfer_receipt_attachments
from public, anon, authenticated, service_role;
grant select, insert, update, delete on
  alert_gps_private.alert_transfer_grant_attachments,
  alert_gps_private.alert_transfer_artifact_jti_claims,
  alert_gps_private.alert_transfer_receipts,
  alert_gps_private.alert_transfer_receipt_attachments
to alert_gps_rpc_owner;

alter table alert_gps_private.alert_transfer_grant_attachments owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_transfer_artifact_jti_claims owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_transfer_receipts owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_transfer_receipt_attachments owner to alert_gps_rpc_owner;

create or replace function alert_gps_private.claim_attachment_transfer_v1(
  p_grant_id uuid,
  p_issuer_community_id uuid,
  p_destination_community_id uuid,
  p_incident_id uuid,
  p_assignment_version bigint,
  p_attachment_id uuid,
  p_ticket_jti text,
  p_request_jti text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment alert_gps_private.alert_transfer_assignments%rowtype;
  v_grant alert_gps_private.alert_transfer_grants%rowtype;
  v_claimed integer;
begin
  if p_grant_id is null or p_issuer_community_id is null
     or p_destination_community_id is null or p_incident_id is null
     or p_assignment_version is null or p_assignment_version < 1
     or p_attachment_id is null
     or p_ticket_jti is null or length(p_ticket_jti) not between 16 and 256
     or p_ticket_jti ~ '[^A-Za-z0-9_-]'
     or p_request_jti is null or length(p_request_jti) not between 16 and 256
     or p_request_jti ~ '[^A-Za-z0-9_-]'
     or p_ticket_jti = p_request_jti then
    raise exception using errcode='22023', message='invalid_attachment_transfer_claim';
  end if;

  select a.* into v_assignment
  from alert_gps_private.alert_transfer_assignments a
  where a.issuer_community_id=p_issuer_community_id
    and a.incident_id=p_incident_id
  for update;

  if not found or v_assignment.active is not true
     or v_assignment.destination_community_id <> p_destination_community_id
     or v_assignment.assignment_version <> p_assignment_version then
    raise exception using errcode='P0001', message='transfer_assignment_not_current';
  end if;

  select g.* into v_grant
  from alert_gps_private.alert_transfer_grants g
  where g.grant_id=p_grant_id and g.issuer_community_id=p_issuer_community_id
    and g.destination_community_id=p_destination_community_id
    and g.incident_id=p_incident_id and g.assignment_version=p_assignment_version
  for update;

  if not found or v_grant.revoked_at is not null
     or v_grant.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode='P0001', message='transfer_grant_not_active';
  end if;

  if not exists (
    select 1 from alert_gps_private.alert_transfer_grant_attachments ga
    where ga.grant_id=p_grant_id and ga.attachment_id=p_attachment_id
  ) then
    raise exception using errcode='P0001', message='attachment_not_authorized';
  end if;

  -- Source consumes ticket JTI and destination's request-proof JTI atomically.
  insert into alert_gps_private.alert_transfer_artifact_jti_claims
    (community_id,jti,purpose,grant_id,incident_id,assignment_version,attachment_id)
  values
    (p_issuer_community_id,p_ticket_jti,'attachment_ticket',p_grant_id,p_incident_id,p_assignment_version,p_attachment_id),
    (p_destination_community_id,p_request_jti,'attachment_request',p_grant_id,p_incident_id,p_assignment_version,p_attachment_id)
  on conflict do nothing;

  get diagnostics v_claimed = row_count;
  if v_claimed <> 2 then
    raise exception using errcode='P0001', message='attachment_transfer_replay';
  end if;
  return true;
end
$function$;

create or replace function alert_gps_private.accept_transfer_receipt_v1(
  p_receipt_id uuid,
  p_grant_id uuid,
  p_issuer_community_id uuid,
  p_destination_community_id uuid,
  p_incident_id uuid,
  p_assignment_version bigint,
  p_receipt_jti text,
  p_projection_sha256 bytea,
  p_received_at timestamptz,
  p_attachment_receipts jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment alert_gps_private.alert_transfer_assignments%rowtype;
  v_grant alert_gps_private.alert_transfer_grants%rowtype;
  v_item jsonb;
  v_attachment_id uuid;
  v_hash bytea;
  v_previous_status text;
  v_count integer := 0;
begin
  if p_receipt_id is null or p_grant_id is null or p_issuer_community_id is null
     or p_destination_community_id is null or p_incident_id is null
     or p_assignment_version is null or p_assignment_version < 1
     or p_receipt_jti is null or length(p_receipt_jti) not between 16 and 256
     or p_receipt_jti ~ '[^A-Za-z0-9_-]'
     or p_projection_sha256 is null or octet_length(p_projection_sha256) <> 32
     or p_received_at is null or p_attachment_receipts is null then
    raise exception using errcode='22023', message='invalid_transfer_receipt';
  end if;
  if pg_catalog.jsonb_typeof(p_attachment_receipts) is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_attachment_receipts) > 2 then
    raise exception using errcode='22023', message='invalid_transfer_receipt';
  end if;

  select a.* into v_assignment
  from alert_gps_private.alert_transfer_assignments a
  where a.issuer_community_id=p_issuer_community_id and a.incident_id=p_incident_id
  for update;

  if not found or v_assignment.active is not true
     or v_assignment.destination_community_id <> p_destination_community_id
     or v_assignment.assignment_version <> p_assignment_version then
    raise exception using errcode='P0001', message='transfer_assignment_not_current';
  end if;

  select g.* into v_grant
  from alert_gps_private.alert_transfer_grants g
  where g.grant_id=p_grant_id and g.issuer_community_id=p_issuer_community_id
    and g.destination_community_id=p_destination_community_id
    and g.incident_id=p_incident_id and g.assignment_version=p_assignment_version
  for update;

  if not found or v_grant.revoked_at is not null
     or v_grant.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode='P0001', message='transfer_grant_not_active';
  end if;

  insert into alert_gps_private.alert_transfer_artifact_jti_claims
    (community_id,jti,purpose,grant_id,incident_id,assignment_version,attachment_id)
  values
    (p_destination_community_id,p_receipt_jti,'transfer_receipt',p_grant_id,p_incident_id,p_assignment_version,null)
  on conflict do nothing;

  if not found then
    raise exception using errcode='P0001', message='transfer_receipt_replay';
  end if;

  insert into alert_gps_private.alert_transfer_receipts
    (receipt_id,grant_id,issuer_community_id,destination_community_id,incident_id,
     assignment_version,projection_sha256,received_at)
  values
    (p_receipt_id,p_grant_id,p_issuer_community_id,p_destination_community_id,p_incident_id,
     p_assignment_version,p_projection_sha256,p_received_at);

  for v_item in select value from pg_catalog.jsonb_array_elements(p_attachment_receipts)
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or (select count(*) from pg_catalog.jsonb_object_keys(v_item)) <> 2
       or not (v_item ? 'attachment_id') or not (v_item ? 'sha256')
       or v_item->>'attachment_id' !~ '^[0-9a-fA-F-]{36}$'
       or v_item->>'sha256' !~ '^[a-f0-9]{64}$' then
      raise exception using errcode='22023', message='invalid_transfer_receipt_attachment';
    end if;
    v_attachment_id := (v_item->>'attachment_id')::uuid;
    v_hash := pg_catalog.decode(v_item->>'sha256','hex');
    if not exists (
      select 1 from alert_gps_private.alert_transfer_grant_attachments ga
      where ga.grant_id=p_grant_id and ga.attachment_id=v_attachment_id
    ) then
      raise exception using errcode='P0001', message='receipt_attachment_not_authorized';
    end if;
    insert into alert_gps_private.alert_transfer_receipt_attachments(receipt_id,attachment_id,sha256)
    values (p_receipt_id,v_attachment_id,v_hash);
    v_count := v_count + 1;
  end loop;

  if v_count <> (select count(*) from alert_gps_private.alert_transfer_receipt_attachments ra
                 where ra.receipt_id=p_receipt_id) then
    raise exception using errcode='P0001', message='duplicate_receipt_attachment';
  end if;

  select i.status into v_previous_status
  from alert_gps_private.alert_incidents i
  where i.issuer_community_id=p_issuer_community_id and i.incident_id=p_incident_id
    and i.status in ('assigned','reassigned')
  for update;

  if not found then
    raise exception using errcode='P0001', message='incident_not_awaiting_community_receipt';
  end if;

  update alert_gps_private.alert_incidents i
  set status='community_received', updated_at=pg_catalog.clock_timestamp()
  where i.issuer_community_id=p_issuer_community_id and i.incident_id=p_incident_id;

  insert into alert_gps_private.alert_incident_events
    (issuer_community_id,incident_id,event_type,from_status,to_status,actor_type,reason_code)
  values
    (p_issuer_community_id,p_incident_id,'community_transfer_received',
     v_previous_status,'community_received','system','signed_receipt_accepted');

  return true;
end
$function$;

alter function alert_gps_private.claim_attachment_transfer_v1(uuid,uuid,uuid,uuid,bigint,uuid,text,text)
  owner to alert_gps_rpc_owner;
alter function alert_gps_private.accept_transfer_receipt_v1(uuid,uuid,uuid,uuid,uuid,bigint,text,bytea,timestamptz,jsonb)
  owner to alert_gps_rpc_owner;

revoke all on function alert_gps_private.claim_attachment_transfer_v1(uuid,uuid,uuid,uuid,bigint,uuid,text,text)
  from public, anon, authenticated;
revoke all on function alert_gps_private.accept_transfer_receipt_v1(uuid,uuid,uuid,uuid,uuid,bigint,text,bytea,timestamptz,jsonb)
  from public, anon, authenticated;
grant execute on function alert_gps_private.claim_attachment_transfer_v1(uuid,uuid,uuid,uuid,bigint,uuid,text,text)
  to service_role;
grant execute on function alert_gps_private.accept_transfer_receipt_v1(uuid,uuid,uuid,uuid,uuid,bigint,text,bytea,timestamptz,jsonb)
  to service_role;

create or replace function public.claim_attachment_transfer_v1(
  p_grant_id uuid, p_issuer_community_id uuid, p_destination_community_id uuid,
  p_incident_id uuid, p_assignment_version bigint, p_attachment_id uuid,
  p_ticket_jti text, p_request_jti text
)
returns boolean language sql security invoker set search_path=pg_catalog
as $function$
  select alert_gps_private.claim_attachment_transfer_v1(
    p_grant_id,p_issuer_community_id,p_destination_community_id,p_incident_id,
    p_assignment_version,p_attachment_id,p_ticket_jti,p_request_jti
  );
$function$;

create or replace function public.accept_transfer_receipt_v1(
  p_receipt_id uuid, p_grant_id uuid, p_issuer_community_id uuid,
  p_destination_community_id uuid, p_incident_id uuid, p_assignment_version bigint,
  p_receipt_jti text, p_projection_sha256 bytea, p_received_at timestamptz,
  p_attachment_receipts jsonb
)
returns boolean language sql security invoker set search_path=pg_catalog
as $function$
  select alert_gps_private.accept_transfer_receipt_v1(
    p_receipt_id,p_grant_id,p_issuer_community_id,p_destination_community_id,
    p_incident_id,p_assignment_version,p_receipt_jti,p_projection_sha256,
    p_received_at,p_attachment_receipts
  );
$function$;

revoke all on function public.claim_attachment_transfer_v1(uuid,uuid,uuid,uuid,bigint,uuid,text,text)
  from public, anon, authenticated;
revoke all on function public.accept_transfer_receipt_v1(uuid,uuid,uuid,uuid,uuid,bigint,text,bytea,timestamptz,jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_attachment_transfer_v1(uuid,uuid,uuid,uuid,bigint,uuid,text,text)
  to service_role;
grant execute on function public.accept_transfer_receipt_v1(uuid,uuid,uuid,uuid,uuid,bigint,text,bytea,timestamptz,jsonb)
  to service_role;

revoke create on schema alert_gps_private from alert_gps_rpc_owner;
commit;
