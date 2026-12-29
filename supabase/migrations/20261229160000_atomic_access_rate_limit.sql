-- Atomic, shared rate limiting for public access-link requests.
-- Uses the existing private registration_rate_limits table; no registration rows are changed.

create or replace function public.racam_check_access_rate_limit(
  p_ip_hash text,
  p_email_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_ip_count bigint;
  v_email_count bigint;
begin
  if p_ip_hash is null
     or p_email_hash is null
     or p_ip_hash !~ '^[0-9a-f]{64}$'
     or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid rate-limit key';
  end if;

  -- Serialize attempts for each IP and email across all Edge Function instances.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('racam-access-ip:' || p_ip_hash, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('racam-access-email:' || p_email_hash, 0)
  );

  select count(*)
    into v_ip_count
    from public.registration_rate_limits
   where ip_hash = p_ip_hash
     and attempted_at >= v_now - interval '1 hour';

  select count(*)
    into v_email_count
    from public.registration_rate_limits
   where ip_hash = p_email_hash
     and attempted_at >= v_now - interval '1 hour';

  if v_ip_count >= 5 or v_email_count >= 3 then
    return false;
  end if;

  insert into public.registration_rate_limits (ip_hash, attempted_at)
  values (p_ip_hash, v_now), (p_email_hash, v_now);

  return true;
end;
$$;

revoke all on function public.racam_check_access_rate_limit(text, text) from public;
revoke all on function public.racam_check_access_rate_limit(text, text) from anon, authenticated;
grant execute on function public.racam_check_access_rate_limit(text, text) to service_role;
