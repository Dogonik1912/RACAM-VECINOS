-- RACAM single-community CMS extension.
-- Apply only after community/001_schema.sql in that community's isolated project.
begin;

alter table racam_community.content_sections
  add column if not exists updated_at timestamptz not null default now();
alter table racam_community.content_cards
  add column if not exists media_asset_id uuid
    references racam_community.media_assets(id) on delete set null;
alter table racam_community.content_cards
  add column if not exists updated_at timestamptz not null default now();

create table racam_community.content_fields (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid references racam_community.content_items(id) on delete cascade,
  content_card_id uuid references racam_community.content_cards(id) on delete cascade,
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
create unique index content_fields_item_key
  on racam_community.content_fields(content_item_id, field_key)
  where content_item_id is not null;
create unique index content_fields_card_key
  on racam_community.content_fields(content_card_id, field_key)
  where content_card_id is not null;

alter table racam_community.content_fields enable row level security;
revoke all on racam_community.content_fields from public, anon, authenticated;
grant select, insert, update, delete on racam_community.content_fields to service_role;
grant usage, select on all sequences in schema racam_community to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('racam-community-media', 'racam-community-media', true, 10485760,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;
