-- Single-community project template.
-- Provision one isolated Supabase project per community; never apply this template
-- to the national identity project or to the legacy shared RACAM VECINOS project.
-- This file is intentionally outside supabase/migrations and is not auto-applied.
begin;

create schema if not exists racam_community;

create table racam_community.identity_links (
  id uuid primary key default gen_random_uuid(),
  national_subject uuid not null unique,
  local_auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table racam_community.form_definitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft','published','retired')),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (name, version)
);

create table racam_community.form_fields (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references racam_community.form_definitions(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  label text not null check (char_length(label) between 1 and 160),
  field_type text not null
    check (field_type in ('short_text','long_text','email','phone','date','single_choice','multi_choice','boolean')),
  required boolean not null default false,
  position integer not null default 0,
  options jsonb not null default '[]'::jsonb
    check (jsonb_typeof(options) = 'array' and pg_column_size(options) <= 8192),
  unique (form_id, field_key)
);

create table racam_community.membership_requests (
  id uuid primary key default gen_random_uuid(),
  identity_link_id uuid not null references racam_community.identity_links(id),
  form_id uuid not null references racam_community.form_definitions(id),
  form_version integer not null check (form_version > 0),
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 65536),
  terms_version text not null check (char_length(terms_version) between 1 and 80),
  privacy_version text not null check (char_length(privacy_version) between 1 and 80),
  consented_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','suspended','withdrawn')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index membership_requests_status_created_idx
  on racam_community.membership_requests(status, created_at desc);
create index membership_requests_identity_idx
  on racam_community.membership_requests(identity_link_id, created_at desc);

create table racam_community.membership_roles (
  id uuid primary key default gen_random_uuid(),
  identity_link_id uuid not null references racam_community.identity_links(id) on delete cascade,
  role text not null check (role in ('member','editor','community_admin')),
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index membership_roles_one_live_role
  on racam_community.membership_roles(identity_link_id, role)
  where revoked_at is null;

create table racam_community.content_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  status text not null default 'draft' check (status in ('draft','published','archived','deleted')),
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table racam_community.content_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  position integer not null default 0,
  status text not null default 'published' check (status in ('draft','published','hidden')),
  created_at timestamptz not null default now()
);

create table racam_community.content_cards (
  id uuid primary key default gen_random_uuid(),
  section_id uuid references racam_community.content_sections(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  image_path text,
  target_url text,
  position integer not null default 0,
  status text not null default 'published' check (status in ('draft','published','hidden')),
  created_at timestamptz not null default now()
);

create table racam_community.media_assets (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  media_type text not null check (media_type in ('image/jpeg','image/png','image/webp')),
  byte_size bigint not null check (byte_size between 1 and 10485760),
  alt_text text not null default '' check (char_length(alt_text) <= 300),
  is_cover boolean not null default false,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index media_assets_one_cover
  on racam_community.media_assets(is_cover) where is_cover;

create table racam_community.audit_log (
  id bigint generated always as identity primary key,
  actor_auth_user_id uuid,
  action text not null check (char_length(action) between 1 and 100),
  entity_type text not null check (char_length(entity_type) between 1 and 100),
  entity_id text,
  outcome text not null check (outcome in ('success','denied','failure')),
  created_at timestamptz not null default now()
);
create index community_audit_created_idx on racam_community.audit_log(created_at desc);

-- All application tables start deny-by-default. Add narrowly scoped RLS policies
-- only after their corresponding server-side authorization tests exist.
do $$
declare t text;
begin
  foreach t in array array[
    'identity_links','form_definitions','form_fields','membership_requests',
    'membership_roles','content_items','content_sections','content_cards',
    'media_assets','audit_log'
  ] loop
    execute format('alter table racam_community.%I enable row level security', t);
    execute format('revoke all on racam_community.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on racam_community.%I to service_role', t);
  end loop;
end $;
revoke update, delete on racam_community.audit_log from service_role;
grant select, insert on racam_community.audit_log to service_role;

revoke all on schema racam_community from public, anon, authenticated;
grant usage on schema racam_community to service_role;
grant usage, select on all sequences in schema racam_community to service_role;
alter default privileges in schema racam_community
  revoke all on tables from public, anon, authenticated;
alter default privileges in schema racam_community
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema racam_community
  grant usage, select on sequences to service_role;

commit;
