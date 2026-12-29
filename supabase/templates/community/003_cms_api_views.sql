-- Server-only PostgREST bridge for a single community CMS.
-- Apply only after community/001_schema.sql and community/002_content_management.sql.
begin;

create or replace view public.racam_community_admin_roles
with (security_invoker = true) as
select il.local_auth_user_id as auth_user_id, mr.role,
       (mr.revoked_at is null) as active
from racam_community.membership_roles mr
join racam_community.identity_links il
  on il.id = mr.identity_link_id
where mr.role in ('community_admin','editor');

create or replace view public.racam_community_content_items
with (security_invoker = true) as
select id, slug, title, body, status, created_by, updated_by, created_at, updated_at, deleted_at
from racam_community.content_items;

create or replace view public.racam_community_content_sections
with (security_invoker = true) as
select id, title, position, status, created_at, updated_at
from racam_community.content_sections;

create or replace view public.racam_community_content_cards
with (security_invoker = true) as
select id, section_id, title, description, image_path, media_asset_id, target_url, position, status, created_at, updated_at
from racam_community.content_cards;

create or replace view public.racam_community_content_fields
with (security_invoker = true) as
select id, content_item_id, content_card_id, field_key, label, field_type, value, options, position, created_at, updated_at
from racam_community.content_fields;

create or replace view public.racam_community_media_assets
with (security_invoker = true) as
select id, storage_path, media_type, byte_size, alt_text, is_cover, uploaded_by, created_at
from racam_community.media_assets;

create or replace view public.racam_community_audit_log
with (security_invoker = true) as
select id, actor_auth_user_id, action, entity_type, entity_id, outcome, created_at
from racam_community.audit_log;

revoke all on public.racam_community_admin_roles,
  public.racam_community_content_items,
  public.racam_community_content_sections,
  public.racam_community_content_cards,
  public.racam_community_content_fields,
  public.racam_community_media_assets,
  public.racam_community_audit_log
from public, anon, authenticated;

grant select on public.racam_community_admin_roles to service_role;
grant select, insert, update, delete on
  public.racam_community_content_items,
  public.racam_community_content_sections,
  public.racam_community_content_cards,
  public.racam_community_content_fields,
  public.racam_community_media_assets
to service_role;
grant select, insert on public.racam_community_audit_log to service_role;

commit;
