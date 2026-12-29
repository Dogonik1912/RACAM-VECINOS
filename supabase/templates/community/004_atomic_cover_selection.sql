-- Atomic cover-image selection for one isolated community CMS.
begin;

create or replace function public.racam_community_set_cover(
  p_media_id uuid,
  p_actor uuid
) returns void
language plpgsql
security definer
set search_path = pg_catalog, racam_community
as $$
begin
  if not exists (
    select 1
    from racam_community.membership_roles mr
    join racam_community.identity_links il on il.id = mr.identity_link_id
    where il.local_auth_user_id = p_actor
      and il.revoked_at is null
      and mr.revoked_at is null
      and mr.role in ('community_admin','editor')
  ) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('racam_community_cover'));

  if not exists (select 1 from racam_community.media_assets where id = p_media_id) then
    raise exception 'media_not_found' using errcode = 'P0002';
  end if;

  update racam_community.media_assets set is_cover = false where is_cover = true;
  update racam_community.media_assets set is_cover = true where id = p_media_id;

  insert into racam_community.audit_log
    (actor_auth_user_id, action, entity_type, entity_id, outcome)
  values (p_actor, 'cover_image_changed', 'media_asset', p_media_id::text, 'success');
end;
$$;

revoke all on function public.racam_community_set_cover(uuid, uuid) from public, anon, authenticated;
grant execute on function public.racam_community_set_cover(uuid, uuid) to service_role;

commit;
