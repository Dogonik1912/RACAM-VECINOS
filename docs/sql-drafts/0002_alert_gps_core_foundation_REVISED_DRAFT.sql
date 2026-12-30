-- DRAFT V2.4 ONLY — DO NOT APPLY DIRECTLY.
-- ALERTA GPS M001 revised design: composite identity, one-time JTI claim,
-- append-only evidence, and one atomic receive RPC.
-- This file intentionally remains under docs/sql-drafts, outside supabase/migrations.
-- Requires independent SQL/security review, backup/restore proof, legal approval,
-- isolated tests, and explicit deployment authorization.

begin;

create schema if not exists alert_gps_private;
revoke all on schema alert_gps_private from public, anon, authenticated;
grant usage on schema alert_gps_private to service_role;


-- Dedicated non-login function owner. Supabase's postgres role is not a
-- superuser, but is documented to have CREATEROLE and BYPASSRLS capabilities.
-- PostgreSQL 16+ automatically grants a role created by a non-superuser back
-- to its creator with ADMIN=true, SET=false, INHERIT=false. The preflight below
-- permits exactly that one creation-time membership and rejects all others.
do $role_setup$
declare
  v_owner_oid oid;
  v_creator_oid oid;
  v_created boolean := false;
  v_memberships integer;
begin
  if current_user <> 'postgres' then
    raise exception 'M001 must run as the Supabase postgres migration role';
  end if;

  if not exists (select 1 from pg_roles where rolname = 'alert_gps_rpc_owner') then
    -- All privileged attributes are omitted (therefore false by default);
    -- NOINHERIT and BYPASSRLS are explicit.
    create role alert_gps_rpc_owner nologin noinherit bypassrls;
    v_created := true;
  end if;

  select oid into v_owner_oid from pg_roles
  where rolname = 'alert_gps_rpc_owner';
  select oid into v_creator_oid from pg_roles
  where rolname = current_user;

  select count(*) into v_memberships
  from pg_auth_members
  where roleid = v_owner_oid or member = v_owner_oid;

  if v_created then
    if v_memberships <> 1 or not exists (
      select 1 from pg_auth_members
      where roleid = v_owner_oid
        and member = v_creator_oid
        and admin_option
        and not set_option
        and not inherit_option
    ) then
      raise exception 'new RPC owner has unexpected creation-time memberships';
    end if;
  elsif v_memberships <> 0 then
    raise exception 'pre-existing RPC owner has role memberships';
  end if;

  if exists (
    select 1 from pg_shdepend
    where refclassid = 'pg_authid'::regclass
      and refobjid = v_owner_oid
      and deptype = 'o'
  ) then
    raise exception 'RPC owner already owns unrelated objects';
  end if;

  -- Do not ALTER ROLE here: a Supabase migration actor is not a
  -- superuser and PostgreSQL restricts ALTER ROLE attribute changes.
  -- Creation defaults plus explicit NOINHERIT/BYPASSRLS are checked instead.
  if exists (
    select 1 from pg_roles
    where oid = v_owner_oid
      and (rolsuper or rolcanlogin or rolcreatedb or rolcreaterole
        or rolreplication or rolinherit or not rolbypassrls)
  ) then
    raise exception 'RPC owner role attributes are not least-privilege';
  end if;
end
$role_setup$;
grant usage on schema alert_gps_private to alert_gps_rpc_owner;

create table alert_gps_private.alert_community_registry (
  id uuid primary key default gen_random_uuid(),
  community_slug text not null unique
    check (length(btrim(community_slug)) > 0 and community_slug !~ '[[:space:]]'),
  display_name text not null check (length(btrim(display_name)) > 0),
  status text not null default 'pending'
    check (status in ('pending','active','suspended','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table alert_gps_private.alert_community_keys (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  key_id text not null check (length(btrim(key_id)) > 0),
  algorithm text not null default 'ES256' check (algorithm = 'ES256'),
  public_jwk jsonb not null,
  not_before timestamptz not null,
  not_after timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (community_id, key_id),
  check (not_after > not_before),
  check (jsonb_typeof(public_jwk) = 'object'),
  check (public_jwk->>'kty' = 'EC' and public_jwk->>'crv' = 'P-256'),
  check (public_jwk ?& array['kty','crv','x','y']),
  check ((public_jwk - array['kty','crv','x','y']) = '{}'::jsonb),
  check (public_jwk->>'x' ~ '^[A-Za-z0-9_-]{43}$'),
  check (public_jwk->>'y' ~ '^[A-Za-z0-9_-]{43}$')
);

-- Incident identity is issuer-scoped, matching the protocol: issuer + incident_id.
create table alert_gps_private.alert_incidents (
  issuer_community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  incident_id uuid not null,
  status text not null default 'received'
    check (status in (
      'received','national_review','assigned','community_received',
      'in_progress','resolved','rejected','reassigned'
    )),
  routing_outcome text not null default 'needs_review'
    check (routing_outcome in (
      'verified_unique_match','needs_review',
      'no_active_community','destination_unavailable'
    )),
  category_code text not null check (length(btrim(category_code)) > 0),
  source_payload_hash bytea not null check (octet_length(source_payload_hash) = 32),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (issuer_community_id, incident_id)
);

-- JTI claim is inserted first inside the receive transaction. It deliberately
-- has no incident FK so a replay can be detected before any incident side effect.
create table alert_gps_private.alert_jti_claims (
  issuer_community_id uuid not null
    references alert_gps_private.alert_community_registry(id),
  jti text not null check (length(jti) between 16 and 256 and jti !~ '[^A-Za-z0-9_-]'),
  incident_id uuid not null,
  payload_sha256 bytea not null check (octet_length(payload_sha256) = 32),
  claimed_at timestamptz not null default now(),
  primary key (issuer_community_id, jti),
  unique (issuer_community_id, jti, incident_id, payload_sha256)
);

create table alert_gps_private.alert_event_receipts (
  issuer_community_id uuid not null,
  jti text not null,
  incident_id uuid not null,
  payload_sha256 bytea not null check (octet_length(payload_sha256) = 32),
  result_code text not null
    check (result_code in ('accepted','duplicate','idempotency_conflict')),
  received_at timestamptz not null default now(),
  primary key (issuer_community_id, jti),
  foreign key (issuer_community_id, jti, incident_id, payload_sha256)
    references alert_gps_private.alert_jti_claims(issuer_community_id, jti, incident_id, payload_sha256),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_incidents(issuer_community_id, incident_id)
);

create table alert_gps_private.alert_incident_events (
  id uuid primary key default gen_random_uuid(),
  issuer_community_id uuid not null,
  incident_id uuid not null,
  event_type text not null check (length(btrim(event_type)) > 0),
  from_status text,
  to_status text not null
    check (to_status in (
      'received','national_review','assigned','community_received',
      'in_progress','resolved','rejected','reassigned'
    )),
  actor_type text not null check (actor_type = 'system'),
  reason_code text,
  created_at timestamptz not null default now(),
  foreign key (issuer_community_id, incident_id)
    references alert_gps_private.alert_incidents(issuer_community_id, incident_id)
);

create index alert_incidents_status_received_idx
  on alert_gps_private.alert_incidents (status, received_at desc);
create index alert_incident_events_incident_time_idx
  on alert_gps_private.alert_incident_events
    (issuer_community_id, incident_id, created_at);

-- One transaction per call: claim JTI -> lock/create incident -> compare hash
-- -> receipt -> initial event. Exceptions roll back the complete call.
create or replace function alert_gps_private.receive_alert_v1(
  p_issuer_slug text,
  p_incident_id uuid,
  p_jti text,
  p_payload_sha256 bytea,
  p_category_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, alert_gps_private
as $function$
declare
  v_community_id uuid;
  v_claimed integer;
  v_inserted integer;
  v_existing_hash bytea;
  v_status text;
begin
  if p_issuer_slug is null or length(btrim(p_issuer_slug)) = 0
     or p_incident_id is null
     or p_jti is null or length(p_jti) not between 16 and 256 or p_jti ~ '[^A-Za-z0-9_-]'
     or p_payload_sha256 is null or octet_length(p_payload_sha256) <> 32
     or p_category_code is null or length(btrim(p_category_code)) = 0 then
    return jsonb_build_object('code','invalid_payload');
  end if;

  select c.id into v_community_id
  from alert_gps_private.alert_community_registry c
  where c.community_slug = p_issuer_slug and c.status = 'active';

  if v_community_id is null then
    return jsonb_build_object('code','issuer_not_allowed');
  end if;

  insert into alert_gps_private.alert_jti_claims
    (issuer_community_id, jti, incident_id, payload_sha256)
  values
    (v_community_id, p_jti, p_incident_id, p_payload_sha256)
  on conflict (issuer_community_id, jti) do nothing;

  get diagnostics v_claimed = row_count;
  if v_claimed = 0 then
    return jsonb_build_object('code','replay_detected');
  end if;

  insert into alert_gps_private.alert_incidents
    (issuer_community_id, incident_id, category_code, source_payload_hash)
  values
    (v_community_id, p_incident_id, p_category_code, p_payload_sha256)
  on conflict (issuer_community_id, incident_id) do nothing;

  get diagnostics v_inserted = row_count;

  select i.source_payload_hash, i.status
    into v_existing_hash, v_status
  from alert_gps_private.alert_incidents i
  where i.issuer_community_id = v_community_id
    and i.incident_id = p_incident_id
  for update;

  if v_existing_hash is distinct from p_payload_sha256 then
    insert into alert_gps_private.alert_event_receipts
      (issuer_community_id, jti, incident_id, payload_sha256, result_code)
    values (v_community_id, p_jti, p_incident_id, p_payload_sha256, 'idempotency_conflict');

    return jsonb_build_object('code','idempotency_conflict');
  end if;

  if v_inserted = 1 then
    insert into alert_gps_private.alert_incident_events
      (issuer_community_id, incident_id, event_type, from_status, to_status, actor_type)
    values (v_community_id, p_incident_id, 'received', null, 'received', 'system');

    insert into alert_gps_private.alert_event_receipts
      (issuer_community_id, jti, incident_id, payload_sha256, result_code)
    values (v_community_id, p_jti, p_incident_id, p_payload_sha256, 'accepted');

    return jsonb_build_object('code','accepted');
  end if;

  insert into alert_gps_private.alert_event_receipts
    (issuer_community_id, jti, incident_id, payload_sha256, result_code)
  values (v_community_id, p_jti, p_incident_id, p_payload_sha256, 'duplicate');

  return jsonb_build_object('code','duplicate');
end;
$function$;

-- Defense in depth. No direct client access. The backend receives read-only
-- access to the public-key registry; all writes go through the atomic RPC.
alter table alert_gps_private.alert_community_registry enable row level security;
alter table alert_gps_private.alert_community_keys enable row level security;
alter table alert_gps_private.alert_incidents enable row level security;
alter table alert_gps_private.alert_jti_claims enable row level security;
alter table alert_gps_private.alert_event_receipts enable row level security;
alter table alert_gps_private.alert_incident_events enable row level security;

alter table alert_gps_private.alert_community_registry force row level security;
alter table alert_gps_private.alert_community_keys force row level security;
alter table alert_gps_private.alert_incidents force row level security;
alter table alert_gps_private.alert_jti_claims force row level security;
alter table alert_gps_private.alert_event_receipts force row level security;
alter table alert_gps_private.alert_incident_events force row level security;

revoke all on all tables in schema alert_gps_private
  from public, anon, authenticated, service_role;
grant select on
  alert_gps_private.alert_community_registry,
  alert_gps_private.alert_community_keys
to service_role;

revoke all on function alert_gps_private.receive_alert_v1(text, uuid, text, bytea, text)
  from public, anon, authenticated;
grant execute on function alert_gps_private.receive_alert_v1(text, uuid, text, bytea, text)
  to service_role;

-- PostgREST exposes the public schema by default. Keep the data tables and
-- SECURITY DEFINER implementation private; this SECURITY INVOKER shim is
-- executable only by service_role and delegates to the private transaction.
create or replace function public.receive_alert_v1(
  p_issuer_slug text,
  p_incident_id uuid,
  p_jti text,
  p_payload_sha256 bytea,
  p_category_code text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog
as $function$
  select alert_gps_private.receive_alert_v1(
    p_issuer_slug, p_incident_id, p_jti, p_payload_sha256, p_category_code
  );
$function$;

revoke all on function public.receive_alert_v1(text, uuid, text, bytea, text)
  from public, anon, authenticated;
grant execute on function public.receive_alert_v1(text, uuid, text, bytea, text)
  to service_role;

-- Narrow public-schema lookup for the issuer's public verification keys.
-- This avoids exposing alert_gps_private through PostgREST. The service-role
-- Edge Function receives only the selected issuer's public JWKs and key windows.
create or replace function public.get_alert_gps_issuer_keys_v1(p_issuer_slug text)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
  select coalesce(
    jsonb_object_agg(
      c.community_slug,
      jsonb_build_object(
        'status', c.status,
        'keys', coalesce(
          jsonb_object_agg(
            k.key_id,
            jsonb_build_object(
              'jwk', k.public_jwk,
              'status', case when k.revoked_at is null then 'active' else 'revoked' end,
              'notBefore', extract(epoch from k.not_before)::bigint,
              'notAfter', extract(epoch from k.not_after)::bigint,
              'revokedAt', case when k.revoked_at is null then null
                else extract(epoch from k.revoked_at)::bigint end
            )
          ) filter (where k.id is not null),
          '{}'::jsonb
        )
      )
    ),
    '{}'::jsonb
  )
  from alert_gps_private.alert_community_registry c
  left join alert_gps_private.alert_community_keys k on k.community_id = c.id
  where c.community_slug = p_issuer_slug
  group by c.id, c.community_slug, c.status;
$function$;

revoke all on function public.get_alert_gps_issuer_keys_v1(text)
  from public, anon, authenticated;
grant execute on function public.get_alert_gps_issuer_keys_v1(text)
  to service_role;


-- PostgreSQL requires the new owner to have CREATE on the containing schema
-- and the migration executor to be able to SET ROLE to the new owner.
-- Grant both only for this ownership handoff, then revoke them immediately.
-- INHERIT FALSE prevents privilege inheritance; SET TRUE permits the required
-- ownership transfer. This is not a permanent membership.
grant create on schema alert_gps_private to alert_gps_rpc_owner;
grant alert_gps_rpc_owner to current_user with inherit false, set true;

-- The definer identity is a dedicated NOLOGIN role, never postgres or
-- service_role. BYPASSRLS is paired with narrow object grants and no login.
-- The NOLOGIN definer role owns only this private schema's six tables;
-- it is not a member of application roles and has no credentials.
alter table alert_gps_private.alert_community_registry owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_community_keys owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_incidents owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_jti_claims owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_event_receipts owner to alert_gps_rpc_owner;
alter table alert_gps_private.alert_incident_events owner to alert_gps_rpc_owner;
alter function alert_gps_private.receive_alert_v1(text, uuid, text, bytea, text)
  owner to alert_gps_rpc_owner;

-- Remove the migration executor's temporary self-granted SET ROLE path and
-- the owner's schema CREATE privilege. PostgreSQL retains its immutable
-- bootstrap-superuser-created ADMIN membership for the non-superuser role
-- creator; that residual membership has SET=false and INHERIT=false. The
-- migration actor is restricted above to Supabase's trusted postgres role.
-- The owner retains its six objects but cannot create additional objects.
revoke alert_gps_rpc_owner from current_user;
revoke create on schema alert_gps_private from alert_gps_rpc_owner;

-- Explicitly not included in M001: attachment transfer/storage, public map
-- projections, territory routing, outbox delivery, admin CRUD and retention jobs.
-- These require their own contracts, grants, tests and approvals.

commit;
