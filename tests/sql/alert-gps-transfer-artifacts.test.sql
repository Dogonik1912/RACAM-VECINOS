\set ON_ERROR_STOP on
-- PostgreSQL 17 disposable CI database only. Synthetic IDs and hashes.
do $$
declare
  origin_id uuid;
  dest_id uuid;
  incident uuid := '60000000-0000-4000-8000-000000000001';
  v_grant_id uuid := '60000000-0000-4000-8000-000000000002';
  attachment_id uuid := '60000000-0000-4000-8000-000000000003';
  v_receipt_id uuid := '60000000-0000-4000-8000-000000000004';
  rejected boolean;
  n integer;
  old_status text;
begin
  insert into alert_gps_private.alert_community_registry(community_slug,display_name,status)
  values ('artifact-origin','Artifact Origin','active'),
         ('artifact-destination','Artifact Destination','active')
  on conflict (community_slug) do update set status='active';
  select id into origin_id from alert_gps_private.alert_community_registry where community_slug='artifact-origin';
  select id into dest_id from alert_gps_private.alert_community_registry where community_slug='artifact-destination';

  insert into alert_gps_private.alert_incidents
    (issuer_community_id,incident_id,status,category_code,source_payload_hash)
  values (origin_id,incident,'assigned','test',decode(repeat('dd',32),'hex'));
  insert into alert_gps_private.alert_transfer_assignments
    (issuer_community_id,incident_id,assignment_version,destination_community_id,active)
  values (origin_id,incident,2,dest_id,true);
  insert into alert_gps_private.alert_transfer_grants
    (grant_id,issuer_community_id,destination_community_id,incident_id,
     assignment_version,grant_jti,expires_at)
  values (v_grant_id,origin_id,dest_id,incident,2,'ARTIFACTGRANTJTI0001',now()+interval '90 seconds');
  insert into alert_gps_private.alert_transfer_grant_attachments(grant_id,attachment_id)
  values (v_grant_id,attachment_id);

  if not alert_gps_private.claim_attachment_transfer_v1(
    v_grant_id,origin_id,dest_id,incident,2,attachment_id,
    'ARTIFACTTICKETJTI0001','ARTIFACTREQUESTJTI001'
  ) then raise exception 'valid attachment transfer claim not accepted'; end if;

  select count(*) into n from alert_gps_private.alert_transfer_artifact_jti_claims g
  where g.grant_id=v_grant_id;
  if n <> 2 then raise exception 'expected two durable attachment JTI claims, got %',n; end if;

  rejected := false;
  begin
    perform alert_gps_private.claim_attachment_transfer_v1(
      v_grant_id,origin_id,dest_id,incident,2,attachment_id,
      'ARTIFACTTICKETJTI0001','ARTIFACTREQUESTJTI002'
    );
  exception when others then
    if sqlerrm <> 'attachment_transfer_replay' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'attachment ticket replay was accepted'; end if;
  select count(*) into n from alert_gps_private.alert_transfer_artifact_jti_claims g
  where g.grant_id=v_grant_id;
  if n <> 2 then raise exception 'replayed ticket left a partial request claim'; end if;

  rejected := false;
  begin
    perform alert_gps_private.claim_attachment_transfer_v1(
      v_grant_id,origin_id,dest_id,incident,2,'60000000-0000-4000-8000-000000000099',
      'ARTIFACTTICKETJTI0002','ARTIFACTREQUESTJTI003'
    );
  exception when others then
    if sqlerrm <> 'attachment_not_authorized' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'attachment outside grant allowlist was accepted'; end if;


  rejected := false;
  begin
    perform alert_gps_private.accept_transfer_receipt_v1(
      '60000000-0000-4000-8000-000000000006',v_grant_id,origin_id,dest_id,incident,2,
      'ARTIFACTRECEIPTJTI002',decode(repeat('ee',32),'hex'),now(),
      jsonb_build_array(jsonb_build_object('attachment_id','60000000-0000-4000-8000-000000000099','sha256',repeat('a',64)))
    );
  exception when others then
    if sqlerrm <> 'receipt_attachment_not_authorized' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'receipt accepted an attachment outside grant allowlist'; end if;

  if not alert_gps_private.accept_transfer_receipt_v1(
    v_receipt_id,v_grant_id,origin_id,dest_id,incident,2,'ARTIFACTRECEIPTJTI001',
    decode(repeat('ee',32),'hex'),now(),
    jsonb_build_array(jsonb_build_object('attachment_id',attachment_id::text,'sha256',repeat('a',64)))
  ) then raise exception 'valid signed receipt metadata not accepted'; end if;

  rejected := false;
  begin
    perform alert_gps_private.accept_transfer_receipt_v1(
      '60000000-0000-4000-8000-000000000005',v_grant_id,origin_id,dest_id,incident,2,
      'ARTIFACTRECEIPTJTI001',decode(repeat('ee',32),'hex'),now(),'[]'::jsonb
    );
  exception when others then
    if sqlerrm <> 'transfer_receipt_replay' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'receipt JTI replay was accepted'; end if;

  select status into old_status from alert_gps_private.alert_incidents
  where issuer_community_id=origin_id and incident_id=incident;
  if old_status <> 'community_received' then raise exception 'receipt did not advance incident status'; end if;

  select from_status into old_status from alert_gps_private.alert_incident_events
  where issuer_community_id=origin_id and incident_id=incident
    and event_type='community_transfer_received';
  if old_status <> 'assigned' then raise exception 'audit event did not preserve prior status'; end if;

  select count(*) into n from alert_gps_private.alert_transfer_receipt_attachments ra
  where ra.receipt_id=v_receipt_id;
  if n <> 1 then raise exception 'receipt attachment hash was not persisted'; end if;


  select count(*) into n from alert_gps_private.alert_transfer_receipts r where r.grant_id=v_grant_id;
  if n <> 1 then raise exception 'failed receipt left durable partial receipt'; end if;
end $$;

select 'ALERT_GPS_TRANSFER_ARTIFACTS_SQL_TESTS_PASSED' as result;
