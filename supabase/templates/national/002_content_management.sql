-- RACAM ARGENTINA CMS extension.
-- Additive migration for the isolated national Supabase project only.
-- Do not apply to RACAM VECINOS or to community projects.
begin;

create table racam_national.admins (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'national_admin'
    check (role in ('national_admin','national_editor')),
  active boolean not null default true,
  appointed_at timestamptz not null default now(),
  appointed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table racam_national.content_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  status text not null default 'draft'
    check (status in ('draft','published','archived','deleted')),
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table racam_national.content_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  position integer not null default 0,
  status text not null default 'published'
    check (status in ('draft','published','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table racam_national.media_assets (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  media_type text not null
    check (media_type in ('image/jpeg','image/png','image/webp')),
  byte_size bigint not null check (byte_size between 1 and 10485760),
  alt_text text not null default '' check (char_length(alt_text) <= 300),
  is_cover boolean not null default false,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index national_media_assets_one_cover
  on racam_national.media_assets(is_cover) where is_cover;

create table racam_national.content_cards (
  id uuid primary key default gen_random_uuid(),
  section_id uuid references racam_national.content_sections(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  media_asset_id uuid references racam_national.media_assets(id) on delete set null,
  target_url text check (target_url is null or target_url ~ '^https?://'),
  position integer not null default 0,
  status text not null default 'published'
    check (status in ('draft','published','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table racam_national.content_fields (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid references racam_national.content_items(id) on delete cascade,
  content_card_id uuid references racam_national.content_cards(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  label text not null check (char_length(label) between 1 and 160),
  field_type text not null check (field_type in
    ('short_text','long_text','url','email','phone','date','number','boolean','single_choice','multi_choice')),
  value jsonb not null default 'null'::jsonb check (pg_column_size(value) <= 16384),
  options jsonb not null default '[]'::jsonb
    check (jsonb_typeof(options) = 'array' and pg_column_size(options) <= 8192),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((content_item_id is not null)::integer + (content_card_id is not null)::integer = 1)
);
create unique index national_content_fields_item_key
  on racam_national.content_fields(content_item_id, field_key)
  where content_item_id is not null;
create unique index national_content_fields_card_key
  on racam_national.content_fields(content_card_id, field_key)
  where content_card_id is not null;

create index national_content_items_status_updated
  on racam_national.content_items(status, updated_at desc);
create index national_content_sections_position
  on racam_national.content_sections(status, position);
create index national_content_cards_section_position
  on racam_national.content_cards(section_id, status, position);

alter table racam_national.admins enable row level security;
alter table racam_national.content_items enable row level security;
alter table racam_national.content_sections enable row level security;
alter table racam_national.content_cards enable row level security;
alter table racam_national.content_fields enable row level security;
alter table racam_national.media_assets enable row level security;

revoke all on all tables in schema racam_national from public, anon, authenticated;
grant select, insert, update, delete on
  racam_national.admins,
  racam_national.content_items,
  racam_national.content_sections,
  racam_national.content_cards,
  racam_national.content_fields,
  racam_national.media_assets
to service_role;
revoke update, delete on racam_national.audit_log from service_role;
grant select, insert on racam_national.audit_log to service_role;
alter default privileges in schema racam_national
  revoke all on tables from public, anon, authenticated;
alter default privileges in schema racam_national
  grant select, insert, update, delete on tables to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('racam-national-media', 'racam-national-media', true, 10485760,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;
