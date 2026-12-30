\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration smoke tests for ALERTA GPS M001 V2.
-- Never point this script at production or Tafí. CI creates an ephemeral DB.

do $$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='alert_gps_rpc_owner') then create role alert_gps_rpc_owner nologin noinherit bypassrls; end if;
end $$;

\ir ../../docs/sql-drafts/0002_alert_gps_core_foundation_REVISED_DRAFT.sql

insert into alert_gps_private.alert_community_registry (community_slug,display_name,status)
values ('ci-emitter-a','CI Emitter A','active'),
       ('ci-emitter-b','CI Emitter B','active');

-- Exercise the public PostgREST shim under service_role. It must reach the
-- private transaction without granting table DML or exposing the private schema.
set role service_role;
select public.receive_alert_v1(
  'ci-emitter-b',
  '10000000-0000-4000-8000-000000000008'::uuid,
  'JTI00000000000008',
  decode(repeat('33',32),'hex'),
  'rpc_shim_test'
);
reset role;


do $$
declare
  a uuid;
  b uuid;
  incident uuid := '10000000-0000-4000-8000-000000000001';
  h1 bytea := decode(repeat('11',32),'hex');
  h2 bytea := decode(repeat('22',32),'hex');
  r jsonb;
  n bigint;
begin
  select id into a from alert_gps_private.alert_community_registry where community_slug='ci-emitter-a';
  select id into b from alert_gps_private.alert_community_registry where community_slug='ci-emitter-b';

  -- First delivery is accepted.
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',incident,'JTI00000000000001',h1,'test');
  if r->>'code' <> 'accepted' then raise exception 'expected accepted, got %',r; end if;

  -- New JTI, same issuer/incident/hash is a legitimate retry.
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',incident,'JTI00000000000002',h1,'test');
  if r->>'code' <> 'duplicate' then raise exception 'expected duplicate, got %',r; end if;

  -- Same JTI is always replay, regardless of payload or incident.
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',incident,'JTI00000000000001',h2,'test');
  if r->>'code' <> 'replay_detected' then raise exception 'expected replay_detected, got %',r; end if;

  -- Reusing that JTI for a different incident must not create a ghost incident.
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',
    '10000000-0000-4000-8000-000000000010','JTI00000000000001',h1,'test');
  if r->>'code' <> 'replay_detected' then
    raise exception 'expected replay_detected for cross-incident JTI reuse, got %',r;
  end if;
  if exists (
    select 1 from alert_gps_private.alert_incidents
    where issuer_community_id=a
      and incident_id='10000000-0000-4000-8000-000000000010'
  ) then raise exception 'replayed JTI created a cross-incident ghost'; end if;

  -- New JTI but changed body for same business incident is a conflict.
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',incident,'JTI00000000000003',h2,'test');
  if r->>'code' <> 'idempotency_conflict' then raise exception 'expected idempotency_conflict, got %',r; end if;

  -- A conflicting retry must preserve the original hash and create only a conflict receipt.
  if not exists (
    select 1 from alert_gps_private.alert_incidents
    where issuer_community_id=a and incident_id=incident
      and source_payload_hash=h1
  ) then raise exception 'idempotency conflict changed the original incident hash'; end if;
  if not exists (
    select 1 from alert_gps_private.alert_event_receipts
    where issuer_community_id=a and jti='JTI00000000000003'
      and result_code='idempotency_conflict' and payload_sha256=h2
  ) then raise exception 'idempotency conflict receipt missing or incorrect'; end if;

  -- Same incident UUID from another issuer is a separate identity.
  r := alert_gps_private.receive_alert_v1('ci-emitter-b',incident,'JTI00000000000004',h2,'test');
  if r->>'code' <> 'accepted' then raise exception 'expected second issuer accepted, got %',r; end if;

  select count(*) into n from alert_gps_private.alert_incidents
    where incident_id=incident;
  if n <> 2 then raise exception 'expected two issuer-scoped incidents, got %',n; end if;

  select count(*) into n from alert_gps_private.alert_incident_events
    where incident_id=incident;
  if n <> 2 then raise exception 'expected exactly two initial events, got %',n; end if;

  select count(*) into n from alert_gps_private.alert_jti_claims
    where issuer_community_id=a;
  if n <> 3 then raise exception 'expected three distinct JTI claims for issuer A, got %',n; end if;

  -- A disabled issuer cannot create a claim or incident.
  update alert_gps_private.alert_community_registry set status='suspended' where id=a;
  r := alert_gps_private.receive_alert_v1('ci-emitter-a',
    '10000000-0000-4000-8000-000000000002','JTI00000000000005',h1,'test');
  if r->>'code' <> 'issuer_not_allowed' then raise exception 'expected issuer_not_allowed, got %',r; end if;
  select count(*) into n from alert_gps_private.alert_jti_claims
    where issuer_community_id=a and jti='JTI00000000000005';
  if n <> 0 then raise exception 'suspended issuer unexpectedly claimed JTI'; end if;
end $$;


-- Public-key registry shape and issuer-scoped key identity checks.
do $$
declare
  v_community_id uuid;
  rejected boolean;
begin
  select id into v_community_id from alert_gps_private.alert_community_registry
    where community_slug='ci-emitter-a';

  insert into alert_gps_private.alert_community_keys
    (community_id,key_id,public_jwk,not_before,not_after)
  values
    (v_community_id,'fixture-valid-key',
     jsonb_build_object('kty','EC','crv','P-256','x',repeat('A',43),'y',repeat('B',43)),
     now()-interval '1 hour',now()+interval '1 hour');

  rejected := false;
  begin
    insert into alert_gps_private.alert_community_keys
      (community_id,key_id,public_jwk,not_before,not_after)
    values
      (v_community_id,'fixture-private-key',
       jsonb_build_object('kty','EC','crv','P-256','x',repeat('A',43),'y',repeat('B',43),'d',repeat('C',43)),
       now()-interval '1 hour',now()+interval '1 hour');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'private JWK member d was accepted'; end if;

  rejected := false;
  begin
    insert into alert_gps_private.alert_community_keys
      (community_id,key_id,public_jwk,not_before,not_after)
    values
      (v_community_id,'fixture-wrong-curve',
       jsonb_build_object('kty','EC','crv','P-384','x',repeat('A',43),'y',repeat('B',43)),
       now()-interval '1 hour',now()+interval '1 hour');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'non-P-256 JWK was accepted'; end if;

  rejected := false;
  begin
    insert into alert_gps_private.alert_community_keys
      (community_id,key_id,public_jwk,not_before,not_after)
    values
      (v_community_id,'fixture-short-coordinate',
       jsonb_build_object('kty','EC','crv','P-256','x','short','y',repeat('B',43)),
       now()-interval '1 hour',now()+interval '1 hour');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'malformed JWK coordinate was accepted'; end if;

  rejected := false;
  begin
    insert into alert_gps_private.alert_community_keys
      (community_id,key_id,public_jwk,not_before,not_after)
    values
      (v_community_id,'fixture-invalid-window',
       jsonb_build_object('kty','EC','crv','P-256','x',repeat('A',43),'y',repeat('B',43)),
       now(),now());
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'empty key validity window was accepted'; end if;

  if not exists (
    select 1 from alert_gps_private.alert_community_keys
    where alert_community_keys.community_id=v_community_id and key_id='fixture-valid-key'
  ) then raise exception 'valid synthetic public key was not stored'; end if;
end $$;

-- The Edge Function can read only one issuer's public JWK registry through
-- the public shim; it cannot query the private schema directly via PostgREST.
set role service_role;
do $registry_rpc$
declare
  r jsonb;
begin
  r := public.get_alert_gps_issuer_keys_v1('ci-emitter-a');
  if r->'ci-emitter-a'->>'status' <> 'suspended' then
    raise exception 'issuer registry RPC returned wrong issuer status: %', r;
  end if;
  if r->'ci-emitter-a'->'keys'->'fixture-valid-key'->>'status' <> 'active' then
    raise exception 'issuer registry RPC omitted valid key metadata: %', r;
  end if;
  if r->'ci-emitter-a'->'keys'->'fixture-valid-key'->'jwk' ? 'd' then
    raise exception 'issuer registry RPC exposed private key material';
  end if;
  if public.get_alert_gps_issuer_keys_v1('missing-issuer') <> '{}'::jsonb then
    raise exception 'unknown issuer lookup must return an empty object';
  end if;
end
$registry_rpc$;
reset role;

-- Atomic rollback test: force failure after JTI claim and incident insert.
create or replace function alert_gps_private.ci_fail_event_insert()
returns trigger language plpgsql as $$
begin
  raise exception 'ci_injected_event_failure';
end $$;
create trigger ci_fail_event_insert
before insert on alert_gps_private.alert_incident_events
for each row execute function alert_gps_private.ci_fail_event_insert();

do $$
declare
  r jsonb;
  incident uuid := '10000000-0000-4000-8000-000000000099';
  h bytea := decode(repeat('33',32),'hex');
begin
  begin
    r := alert_gps_private.receive_alert_v1(
      'ci-emitter-b', incident, 'JTI00000000000099', h, 'rollback-test');
    raise exception 'expected injected failure did not occur';
  exception when others then
    if sqlerrm = 'expected injected failure did not occur' then raise; end if;
    if sqlerrm <> 'ci_injected_event_failure' then raise; end if;
  end;
  if exists (select 1 from alert_gps_private.alert_jti_claims where jti='JTI00000000000099') then
    raise exception 'JTI claim survived failed transaction';
  end if;
  if exists (select 1 from alert_gps_private.alert_incidents where incident_id=incident) then
    raise exception 'incident survived failed transaction';
  end if;
end $$;

drop trigger ci_fail_event_insert on alert_gps_private.alert_incident_events;
drop function alert_gps_private.ci_fail_event_insert();
-- Schema ACL, forced RLS, and SECURITY DEFINER owner assertions.
do $block$
declare
  t text;
  fn_owner oid;
  owner_bypasses_rls boolean;
begin
  if has_schema_privilege('anon','alert_gps_private','USAGE')
     or has_schema_privilege('authenticated','alert_gps_private','USAGE') then
    raise exception 'client role has private schema USAGE';
  end if;

  foreach t in array array[
    'alert_community_registry','alert_community_keys','alert_incidents',
    'alert_jti_claims','alert_event_receipts','alert_incident_events'
  ] loop
    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='alert_gps_private' and c.relname=t
        and c.relrowsecurity and c.relforcerowsecurity
    ) then
      raise exception 'RLS is not enabled and forced on %',t;
    end if;
  end loop;

  select p.proowner into fn_owner
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='alert_gps_private' and p.proname='receive_alert_v1';

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='alert_gps_private' and p.proname='receive_alert_v1'
      and p.prosecdef
      and p.proconfig @> array['search_path=pg_catalog, alert_gps_private']
  ) then
    raise exception 'receive RPC must be SECURITY DEFINER with fixed search_path';
  end if;

  select (r.rolsuper or r.rolbypassrls) into owner_bypasses_rls
  from pg_roles r where r.oid=fn_owner;
  if owner_bypasses_rls is distinct from true then
    raise exception 'SECURITY DEFINER owner must bypass forced RLS for controlled RPC writes';
  end if;
  if exists (select 1 from pg_roles where oid=fn_owner and (rolsuper or rolcanlogin)) then
    raise exception 'SECURITY DEFINER owner must be non-superuser and NOLOGIN';
  end if;
  if not exists (select 1 from pg_roles where oid=fn_owner and rolname='alert_gps_rpc_owner') then
    raise exception 'SECURITY DEFINER function is not owned by the dedicated least-privilege role';
  end if;
  if exists (
    select 1 from pg_roles
    where oid=fn_owner
      and (rolsuper or rolcanlogin or rolcreatedb or rolcreaterole or rolreplication or rolinherit)
  ) then
    raise exception 'RPC owner has an unexpected powerful role attribute';
  end if;
  -- On Supabase, the non-superuser postgres migration role has one
  -- immutable bootstrap-created ADMIN membership in the dedicated owner role.
  -- It must never carry SET or INHERIT. In the superuser CI harness there may
  -- be no membership at all.
  if (select count(*) from pg_auth_members
      where roleid=fn_owner or member=fn_owner) > 1
     or exists (
       select 1 from pg_auth_members m
       where (m.roleid=fn_owner or m.member=fn_owner)
         and not (
           m.roleid=fn_owner
           and m.member=(select oid from pg_roles where rolname='postgres')
           and m.admin_option
           and not m.set_option
           and not m.inherit_option
           and exists (select 1 from pg_roles g where g.oid=m.grantor and g.rolsuper)
         )
     ) then
    raise exception 'RPC owner has an unexpected or assumable role membership';
  end if;
  if has_schema_privilege(fn_owner,'alert_gps_private','CREATE') then
    raise exception 'RPC owner must not create objects in the private schema';
  end if;
  if exists (
    select 1 from pg_namespace
    where nspname='alert_gps_private' and nspowner=fn_owner
  ) then
    raise exception 'RPC owner must not own the private schema';
  end if;
end $block$;
-- Least-privilege assertions.
do $$
begin
  if has_table_privilege('anon','alert_gps_private.alert_incidents','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'anon has incident table access';
  end if;
  if has_table_privilege('authenticated','alert_gps_private.alert_incidents','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'authenticated has incident table access';
  end if;
  if has_table_privilege('service_role','alert_gps_private.alert_incidents','INSERT,UPDATE,DELETE') then
    raise exception 'service_role has direct incident write access';
  end if;
  if not has_function_privilege('service_role',
    'alert_gps_private.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') then
    raise exception 'service_role cannot execute receive RPC';
  end if;
  if has_function_privilege('anon',
    'alert_gps_private.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') then
    raise exception 'anon can execute receive RPC';
  end if;
  if has_function_privilege('authenticated',
    'alert_gps_private.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') then
    raise exception 'authenticated can execute receive RPC';
  end if;
  if not has_function_privilege('service_role',
    'public.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') then
    raise exception 'service_role cannot execute public receive RPC shim';
  end if;
  if not has_function_privilege('service_role',
    'public.get_alert_gps_issuer_keys_v1(text)','EXECUTE') then
    raise exception 'service_role cannot execute public issuer-key registry RPC';
  end if;
  if has_function_privilege('anon',
    'public.get_alert_gps_issuer_keys_v1(text)','EXECUTE') or
     has_function_privilege('authenticated',
    'public.get_alert_gps_issuer_keys_v1(text)','EXECUTE') then
    raise exception 'untrusted client can execute public issuer-key registry RPC';
  end if;
  if has_function_privilege('anon',
    'public.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') or
     has_function_privilege('authenticated',
    'public.receive_alert_v1(text,uuid,text,bytea,text)','EXECUTE') then
    raise exception 'untrusted client can execute public receive RPC shim';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='receive_alert_v1'
      and not p.prosecdef and p.proconfig @> array['search_path=pg_catalog']
  ) then
    raise exception 'public receive shim must be SECURITY INVOKER with fixed search_path';
  end if;
end $$;

-- Exact receipt-to-claim composite binding: a deliberately mismatched receipt
-- must fail even when issuer/JTI exist. Expected FK violation is tested by
-- asserting that the constraint is present and validated.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='alert_gps_private.alert_event_receipts'::regclass
      and contype='f' and convalidated
      and pg_get_constraintdef(oid) like '%issuer_community_id, jti, incident_id, payload_sha256%'
  ) then
    raise exception 'receipt composite FK is missing or not validated';
  end if;
end $$;

-- Reproduce the actual Supabase-style non-superuser migration actor:
-- CREATEROLE + BYPASSRLS, but not SUPERUSER. PostgreSQL automatically creates
-- an ADMIN membership back to the actor when it creates the dedicated role.
create role ci_alert_gps_migration_actor nologin createrole bypassrls;
create schema ci_alert_gps_handoff authorization ci_alert_gps_migration_actor;

set role ci_alert_gps_migration_actor;
do $handoff_setup$
declare
  v_owner oid;
  v_actor oid;
  v_count integer;
begin
  create role ci_alert_gps_handoff_owner nologin noinherit bypassrls;
  select oid into v_owner from pg_roles where rolname='ci_alert_gps_handoff_owner';
  select oid into v_actor from pg_roles where rolname=current_user;

  select count(*) into v_count from pg_auth_members
  where roleid=v_owner or member=v_owner;
  if v_count <> 1 or not exists (
    select 1 from pg_auth_members
    where roleid=v_owner and member=v_actor
      and admin_option and not set_option and not inherit_option
  ) then
    raise exception 'expected PostgreSQL non-superuser creation-time membership';
  end if;

  -- Creation defaults are the least-privilege role attributes. Do not
  -- ALTER ROLE: the migration actor is deliberately not a superuser.
  if exists (
    select 1 from pg_roles
    where oid=v_owner and
      (rolsuper or rolcanlogin or rolcreatedb or rolcreaterole
       or rolreplication or rolinherit or not rolbypassrls)
  ) then
    raise exception 'created handoff owner attributes are not least-privilege';
  end if;
end
$handoff_setup$;

grant usage, create on schema ci_alert_gps_handoff to ci_alert_gps_handoff_owner;
grant ci_alert_gps_handoff_owner to current_user with inherit false, set true;
create table ci_alert_gps_handoff.transfer_probe (id integer primary key);
create function ci_alert_gps_handoff.transfer_probe_fn()
returns integer language sql as 'select 1';
alter table ci_alert_gps_handoff.transfer_probe owner to ci_alert_gps_handoff_owner;
alter function ci_alert_gps_handoff.transfer_probe_fn() owner to ci_alert_gps_handoff_owner;

revoke ci_alert_gps_handoff_owner from current_user;
revoke create on schema ci_alert_gps_handoff from ci_alert_gps_handoff_owner;
reset role;

do $handoff_check$
declare
  v_owner oid;
begin
  select oid into v_owner from pg_roles where rolname='ci_alert_gps_handoff_owner';
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='ci_alert_gps_handoff'
      and c.relname='transfer_probe' and c.relowner=v_owner
  ) then
    raise exception 'ownership handoff did not transfer the table';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='ci_alert_gps_handoff'
      and p.proname='transfer_probe_fn' and p.proowner=v_owner
  ) then
    raise exception 'ownership handoff did not transfer the function';
  end if;
  if has_schema_privilege(v_owner,'ci_alert_gps_handoff','CREATE') then
    raise exception 'temporary CREATE privilege was not revoked';
  end if;
  -- PostgreSQL retains one immutable bootstrap-superuser grant created
  -- when the non-superuser actor created this role. The temporary self-grant
  -- must be gone; the surviving grant must not permit SET ROLE or inheritance.
  if (select count(*) from pg_auth_members
      where roleid=v_owner or member=v_owner) <> 1
     or not exists (
       select 1 from pg_auth_members m
       join pg_roles g on g.oid=m.grantor
       where m.roleid=v_owner
         and m.member=(select oid from pg_roles where rolname='ci_alert_gps_migration_actor')
         and g.rolsuper
         and m.admin_option
         and not m.set_option
         and not m.inherit_option
     ) then
    raise exception 'only the immutable bootstrap ADMIN membership may remain';
  end if;
  if not exists (
    select 1 from pg_roles
    where oid=v_owner and rolbypassrls and not rolsuper and not rolcanlogin
      and not rolcreatedb and not rolcreaterole and not rolreplication and not rolinherit
  ) then
    raise exception 'dedicated RPC owner attributes are not least-privilege';
  end if;
end
$handoff_check$;

drop schema ci_alert_gps_handoff cascade;
drop role ci_alert_gps_migration_actor;
drop role ci_alert_gps_handoff_owner;

select 'ALERT_GPS_M001_V2_SQL_TESTS_PASSED' as result;
