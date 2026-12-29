-- Server-only PostgREST bridge for the isolated national CMS.
-- Views are updatable but granted only to service_role; browser clients cannot access them.
begin;

create or replace view public.racam_national_admins
with (security_invoker = true) as
select auth_user_id, role, active from racam_national.admins;

create or replace view public.racam_national_content_items
with (security_invoker = true) as
select id, slug, title, body, status, created_by, updated_by, created_at, updated_at, deleted_at
from racam_national.content_items;

create or replace view public.racam_national_content_sections
with (security_invoker = true) as
select id, title, position, status, created_at, updated_at
from racam_national.content_sections;

create or replace view public.racam_national_content_cards
with (security_invoker = true) as
select id, section_id, title, description, media_asset_id, target_url, position, status, created_at, updated_at
from racam_national.content_cards;

create or replace view public.racam_national_content_fields
with (security_invoker = true) as
select id, content_item_id, content_card_id, field_key, label, field_type, value, options, position, created_at, updated_at
from racam_national.content_fields;

create or replace view public.racam_national_media_assets
with (security_invoker = true) as
select id, storage_path, media_type, byte_size, alt_text, is_cover, uploaded_by, created_at
from racam_national.media_assets;

create or replace view public.racam_national_audit_log
with (security_invoker = true) as
select id, actor_auth_user_id, action, entity_type, entity_id, outcome, created_at
from racam_national.audit_log;

revoke all on public.racam_national_admins,
  public.racam_national_content_items,
  public.racam_national_content_sections,
  public.racam_national_content_cards,
  public.racam_national_content_fields,
  public.racam_national_media_assets,
  public.racam_national_audit_log
from public, anon, authenticated;

grant select on public.racam_national_admins to service_role;
grant select, insert, update, delete on
  public.racam_national_content_items,
  public.racam_national_content_sections,
  public.racam_national_content_cards,
  public.racam_national_content_fields,
  public.racam_national_media_assets
to service_role;
grant select, insert on public.racam_national_audit_log to service_role;

commit;
