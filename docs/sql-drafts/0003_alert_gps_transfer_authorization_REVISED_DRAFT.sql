-- EXPERIMENTAL TRANSFER AUTHORIZATION STORAGE — DO NOT APPLY.
-- Companion to M001 draft. Isolated PostgreSQL 17 tests only.
-- This is NOT a Supabase migration and is not wired to production endpoints.
begin;

create table alert_gps_private.alert_transfer_assignments (
  issuer_community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  incident_id uuid not null,
  assignment_version bigint not null check (assignment_version > 0),
  destination_community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (issuer_community_id, incident_id),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_incidents(issuer_community_id, incident_id),
  check (issuer_community_id <> destination_community_id)
);

create table alert_gps_private.alert_transfer_grants (
  grant_id uuid primary key,
  issuer_community_id uuid not null,
  destination_community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  incident_id uuid not null,
  assignment_version bigint not null check (assignment_version > 0),
  grant_jti text not null unique
    check (length(grant_jti) between 16 and 256 and grant_jti !~ '[^A-Za-z0-9_-]'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_incidents(issuer_community_id, incident_id),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_transfer_assignments(issuer_community_id, incident_id)
);

create table alert_gps_private.alert_transfer_jti_claims (
  issuer_community_id uuid not null,
  jti text not null
    check (length(jti) between 16 and 256 and jti !~ '[^A-Za-z0-9_-]'),
  grant_id uuid not null
    references alert_gps_private.alert_transfer_grants(grant_id),
  purpose text not null
    check (purpose in ('grant','destination_proof')),
  claimed_at timestamptz not null default now(),
  primary key (issuer_community_id, jti),
  unique (grant_id, purpose)
);

alter table alert_gps_private.alert_transfer_assignments enable row level security;
alter table alert_gps_private.alert_transfer_assignments force row level security;
alter table alert_gps_private.alert_transfer_grants enable row level security;
alter table alert_gps_private.alert_transfer_grants force row level security;
alter table alert_gps_private.alert_transfer_jti_claims enable row level security;
alter table alert_gps_private.alert_transfer_jti_claims force row level security;

revoke all on alert_gps_private.alert_transfer_assignments,
  alert_gps_private.alert_transfer_grants,
  alert_gps_private.alert_transfer_jti_claims
from public, anon, authenticated, service_role;

grant select, insert, update, delete on
  alert_gps_private.alert_transfer_assignments,
  alert_gps_private.alert_transfer_grants,
  alert_gps_private.alert_transfer_jti_claims
to alert_gps_rpc_owner;

create or replace function alert_gps_private.claim_transfer_authorization_v1(
  p_grant_id uuid,
  p_issuer_community_id uuid,
  p_destination_community_id uuid,
  p_incident_id uuid,
  p_assignment_version bigint,
  p_grant_jti text,
  p_destination_proof_jti text,
  p_now timestamptz default pg_catalog.now()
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
     or p_grant_jti is null or length(p_grant_jti) not between 16 and 256
     or p_grant_jti ~ '[^A-Za-z0-9_-]'
     or p_destination_proof_jti is null
     or length(p_destination_proof_jti) not between 16 and 256
     or p_destination_proof_jti ~ '[^A-Za-z0-9_-]'
     or p_grant_jti = p_destination_proof_jti
     or p_now is null then
    raise exception using errcode='22023', message='invalid_transfer_claim';
  end if;

  -- Lock assignment first. Reassignment must update this same row and
  -- therefore serialize with this claim before any JTI can be consumed.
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
  where g.grant_id=p_grant_id
    and g.issuer_community_id=p_issuer_community_id
    and g.destination_community_id=p_destination_community_id
    and g.incident_id=p_incident_id
    and g.assignment_version=p_assignment_version
    and g.grant_jti=p_grant_jti
  for update;

  if not found or v_grant.revoked_at is not null or v_grant.expires_at <= p_now then
    raise exception using errcode='P0001', message='transfer_grant_not_active';
  end if;

  -- One INSERT statement and one transaction claim both JTIs. If either JTI
  -- already exists, raise so PostgreSQL rolls back BOTH inserted rows.
  insert into alert_gps_private.alert_transfer_jti_claims
    (issuer_community_id,jti,grant_id,purpose)
  values
    (p_issuer_community_id,p_grant_jti,p_grant_id,'grant'),
    (p_destination_community_id,p_destination_proof_jti,p_grant_id,'destination_proof')
  on conflict do nothing;

  get diagnostics v_claimed = row_count;
  if v_claimed <> 2 then
    raise exception using errcode='P0001', message='transfer_jti_replay';
  end if;

  return true;
end
$function$;

grant create on schema alert_gps_private to alert_gps_rpc_owner;

alter function alert_gps_private.claim_transfer_authorization_v1(
  uuid,uuid,uuid,uuid,bigint,text,text,timestamptz
) owner to alert_gps_rpc_owner;

revoke create on schema alert_gps_private from alert_gps_rpc_owner;

revoke all on function alert_gps_private.claim_transfer_authorization_v1(
  uuid,uuid,uuid,uuid,bigint,text,text,timestamptz
) from public, anon, authenticated;

grant execute on function alert_gps_private.claim_transfer_authorization_v1(
  uuid,uuid,uuid,uuid,bigint,text,text,timestamptz
) to service_role;

commit;
