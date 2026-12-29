-- RACAM national identity project template.
-- Apply only to a newly provisioned RACAM ARGENTINA Supabase project after review.
-- This file is intentionally outside supabase/migrations: it is NOT applied by the
-- existing RACAM VECINOS migration pipeline.
begin;

create schema if not exists racam_national;

create table racam_national.identities (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  verified_email text not null check (
    char_length(verified_email) between 3 and 254
    and verified_email = lower(btrim(verified_email))
    and verified_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  email_verified_at timestamptz not null,
  status text not null default 'verified'
    check (status in ('verified','suspended','deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table racam_national.access_codes (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid not null references racam_national.identities(id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_issued_at timestamptz not null default now(),
  check (expires_at > created_at)
);
create unique index access_codes_one_live_per_identity
  on racam_national.access_codes(identity_id)
  where revoked_at is null;

create table racam_national.communities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  display_name text not null check (char_length(display_name) between 2 and 160),
  status text not null default 'planned'
    check (status in ('planned','provisioning','active','suspended','retired')),
  project_ref text unique check (project_ref is null or project_ref ~ '^[a-z0-9]{20}$'),
  public_base_url text,
  contract_version integer not null default 1 check (contract_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'active' or (project_ref is not null and public_base_url like 'https://%'))
);

create table racam_national.audit_log (
  id bigint generated always as identity primary key,
  actor_auth_user_id uuid,
  action text not null check (char_length(action) between 1 and 100),
  entity_type text not null check (char_length(entity_type) between 1 and 100),
  entity_id text,
  outcome text not null check (outcome in ('success','denied','failure')),
  created_at timestamptz not null default now()
);

create index identities_status_idx on racam_national.identities(status);
create index access_codes_identity_expiry_idx
  on racam_national.access_codes(identity_id, expires_at desc);
create index communities_status_idx on racam_national.communities(status);
create index national_audit_created_idx on racam_national.audit_log(created_at desc);

alter table racam_national.identities enable row level security;
alter table racam_national.access_codes enable row level security;
alter table racam_national.communities enable row level security;
alter table racam_national.audit_log enable row level security;

revoke all on schema racam_national from public, anon, authenticated;
revoke all on all tables in schema racam_national from public, anon, authenticated;
grant usage on schema racam_national to service_role;
grant select, insert, update, delete on all tables in schema racam_national to service_role;
revoke update, delete on racam_national.audit_log from service_role;
grant select, insert on racam_national.audit_log to service_role;
grant usage, select on all sequences in schema racam_national to service_role;

alter default privileges in schema racam_national
  revoke all on tables from public, anon, authenticated;
alter default privileges in schema racam_national
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema racam_national
  grant usage, select on sequences to service_role;

commit;
