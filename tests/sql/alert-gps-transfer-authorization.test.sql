\set ON_ERROR_STOP on
-- Requires the isolated M001 V2 smoke setup to have run in this same DB.
-- All identifiers and keys are synthetic. Never run against a hosted project.
do $$
declare
  origin_id uuid;
  dest_id uuid;
  incident uuid := '30000000-0000-4000-8000-000000000001';
  v_grant_id uuid := '30000000-0000-4000-8000-000000000002';
  now_at timestamptz := now();
  rejected boolean;
  n integer;
begin
  insert into alert_gps_private.alert_community_registry(community_slug,display_name,status)
  values ('transfer-origin','Transfer Origin','active'),
         ('transfer-destination','Transfer Destination','active')
  on conflict (community_slug) do update set status='active';

  select id into origin_id from alert_gps_private.alert_community_registry where community_slug='transfer-origin';
  select id into dest_id from alert_gps_private.alert_community_registry where community_slug='transfer-destination';

  insert into alert_gps_private.alert_incidents
    (issuer_community_id,incident_id,category_code,source_payload_hash)
  values (origin_id,incident,'test',decode(repeat('aa',32),'hex'));

  insert into alert_gps_private.alert_transfer_assignments
    (issuer_community_id,incident_id,assignment_version,destination_community_id,active)
  values (origin_id,incident,4,dest_id,true);

  insert into alert_gps_private.alert_transfer_grants
    (grant_id,issuer_community_id,destination_community_id,incident_id,
     assignment_version,grant_jti,expires_at)
  values (v_grant_id,origin_id,dest_id,incident,4,'TRANSFERGRANTJTI0001',now_at+interval '90 seconds');

  if not alert_gps_private.claim_transfer_authorization_v1(
    v_grant_id,origin_id,dest_id,incident,4,
    'TRANSFERGRANTJTI0001','TRANSFERPROOFJTI00001',now_at
  ) then raise exception 'valid transfer claim was not accepted'; end if;

  select count(*) into n from alert_gps_private.alert_transfer_jti_claims g
  where g.grant_id=v_grant_id;
  if n <> 2 then raise exception 'expected exactly two durable JTI claims, got %',n; end if;

  -- Repeating either one-time token must fail without adding a partial claim.
  rejected := false;
  begin
    perform alert_gps_private.claim_transfer_authorization_v1(
      v_grant_id,origin_id,dest_id,incident,4,
      'TRANSFERGRANTJTI0001','TRANSFERPROOFJTI00002',now_at
    );
  exception when others then
    if sqlerrm <> 'transfer_jti_replay' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'grant JTI replay was accepted'; end if;

  select count(*) into n from alert_gps_private.alert_transfer_jti_claims g
  where g.grant_id=v_grant_id;
  if n <> 2 then raise exception 'failed replay left partial JTI claims'; end if;

  -- Stale assignment version / changed destination / revoked grant / expiry.
  update alert_gps_private.alert_transfer_assignments
  set assignment_version=5 where issuer_community_id=origin_id and incident_id=incident;
  rejected := false;
  begin
    perform alert_gps_private.claim_transfer_authorization_v1(
      v_grant_id,origin_id,dest_id,incident,4,
      'TRANSFERGRANTJTI0003','TRANSFERPROOFJTI00003',now_at
    );
  exception when others then
    if sqlerrm <> 'transfer_assignment_not_current' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'stale assignment version was accepted'; end if;

  update alert_gps_private.alert_transfer_assignments
  set assignment_version=4,active=false
  where issuer_community_id=origin_id and incident_id=incident;
  rejected := false;
  begin
    perform alert_gps_private.claim_transfer_authorization_v1(
      v_grant_id,origin_id,dest_id,incident,4,
      'TRANSFERGRANTJTI0004','TRANSFERPROOFJTI00004',now_at
    );
  exception when others then
    if sqlerrm <> 'transfer_assignment_not_current' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'inactive assignment was accepted'; end if;

  update alert_gps_private.alert_transfer_assignments
  set active=true where issuer_community_id=origin_id and incident_id=incident;
  update alert_gps_private.alert_transfer_grants
  set revoked_at=now_at where alert_transfer_grants.grant_id=v_grant_id;
  rejected := false;
  begin
    perform alert_gps_private.claim_transfer_authorization_v1(
      v_grant_id,origin_id,dest_id,incident,4,
      'TRANSFERGRANTJTI0005','TRANSFERPROOFJTI00005',now_at
    );
  exception when others then
    if sqlerrm <> 'transfer_grant_not_active' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'revoked grant was accepted'; end if;

  update alert_gps_private.alert_transfer_grants
  set revoked_at=null,expires_at=now_at-interval '1 second'
  where alert_transfer_grants.grant_id=v_grant_id;
  rejected := false;
  begin
    perform alert_gps_private.claim_transfer_authorization_v1(
      v_grant_id,origin_id,dest_id,incident,4,
      'TRANSFERGRANTJTI0006','TRANSFERPROOFJTI00006',now_at
    );
  exception when others then
    if sqlerrm <> 'transfer_grant_not_active' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'expired grant was accepted'; end if;
end $$;

select 'ALERT_GPS_TRANSFER_AUTHORIZATION_SQL_TESTS_PASSED' as result;
