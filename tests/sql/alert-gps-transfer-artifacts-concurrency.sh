#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL 17 disposable CI database only. Synthetic IDs and JTIs.
origin='artifact-race-origin'
destination='artifact-race-destination'
incident='70000000-0000-4000-8000-000000000001'
grant='70000000-0000-4000-8000-000000000002'
attachment='70000000-0000-4000-8000-000000000003'
ticket_a="$(mktemp)"; ticket_b="$(mktemp)"
receipt_a="$(mktemp)"; receipt_b="$(mktemp)"
trap 'rm -f "$ticket_a" "$ticket_b" "$receipt_a" "$receipt_b"' EXIT

psql -v ON_ERROR_STOP=1 <<SQL
insert into alert_gps_private.alert_community_registry(community_slug,display_name,status)
values ('$origin','Artifact Race Origin','active'),
       ('$destination','Artifact Race Destination','active')
on conflict (community_slug) do update set status='active';
do \$\$
declare o uuid; d uuid;
begin
 select id into o from alert_gps_private.alert_community_registry where community_slug='$origin';
 select id into d from alert_gps_private.alert_community_registry where community_slug='$destination';
 insert into alert_gps_private.alert_incidents
  (issuer_community_id,incident_id,status,category_code,source_payload_hash)
 values (o,'$incident','assigned','race',decode(repeat('ef',32),'hex'));
 insert into alert_gps_private.alert_transfer_assignments
  (issuer_community_id,incident_id,assignment_version,destination_community_id,active)
 values (o,'$incident',1,d,true);
 insert into alert_gps_private.alert_transfer_grants
  (grant_id,issuer_community_id,destination_community_id,incident_id,assignment_version,grant_jti,expires_at)
 values ('$grant',o,d,'$incident',1,'ARTIFACTRACEGRANT0001',now()+interval '90 seconds');
 insert into alert_gps_private.alert_transfer_grant_attachments(grant_id,attachment_id)
 values ('$grant','$attachment');
end
\$\$;
create or replace function alert_gps_private.ci_artifact_claim_delay()
returns trigger language plpgsql as \$\$ begin perform pg_sleep(0.4); return new; end \$\$;
create trigger ci_artifact_claim_delay
before insert on alert_gps_private.alert_transfer_artifact_jti_claims
for each row execute function alert_gps_private.ci_artifact_claim_delay();
SQL

psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$ticket_a" 2>&1 &
select alert_gps_private.claim_attachment_transfer_v1(
 '$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',1,'$attachment','ARTIFACTRACETICKET0001','ARTIFACTRACEREQUEST001');
SQL
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$ticket_b" 2>&1 &
select alert_gps_private.claim_attachment_transfer_v1(
 '$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',1,'$attachment','ARTIFACTRACETICKET0001','ARTIFACTRACEREQUEST002');
SQL
pid_b=$!
status_a=0; wait "$pid_a" || status_a=$?
status_b=0; wait "$pid_b" || status_b=$?
if [[ "$status_a" -eq 0 && "$status_b" -ne 0 ]]; then winner="$ticket_a"; loser="$ticket_b"
elif [[ "$status_b" -eq 0 && "$status_a" -ne 0 ]]; then winner="$ticket_b"; loser="$ticket_a"
else printf 'Expected one attachment winner; statuses=%s,%s\n' "$status_a" "$status_b"; exit 1; fi
if ! grep -q 't' "$winner" || ! grep -q 'attachment_transfer_replay' "$loser"; then
 printf 'Attachment ticket race did not fail closed.\n'; exit 1
fi

psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger ci_artifact_claim_delay on alert_gps_private.alert_transfer_artifact_jti_claims;
SQL
# Reinstall delay for receipt-JTI race.
psql -v ON_ERROR_STOP=1 <<'SQL'
create trigger ci_artifact_claim_delay
before insert on alert_gps_private.alert_transfer_artifact_jti_claims
for each row execute function alert_gps_private.ci_artifact_claim_delay();
SQL

psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$receipt_a" 2>&1 &
select alert_gps_private.accept_transfer_receipt_v1(
 '70000000-0000-4000-8000-000000000004','$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',1,'ARTIFACTRACERECEIPTJTI01',decode(repeat('11',32),'hex'),now(),'[]'::jsonb);
SQL
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$receipt_b" 2>&1 &
select alert_gps_private.accept_transfer_receipt_v1(
 '70000000-0000-4000-8000-000000000005','$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',1,'ARTIFACTRACERECEIPTJTI01',decode(repeat('11',32),'hex'),now(),'[]'::jsonb);
SQL
pid_b=$!
status_a=0; wait "$pid_a" || status_a=$?
status_b=0; wait "$pid_b" || status_b=$?
psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger ci_artifact_claim_delay on alert_gps_private.alert_transfer_artifact_jti_claims;
drop function alert_gps_private.ci_artifact_claim_delay();
SQL
if [[ "$status_a" -eq 0 && "$status_b" -ne 0 ]]; then winner="$receipt_a"; loser="$receipt_b"
elif [[ "$status_b" -eq 0 && "$status_a" -ne 0 ]]; then winner="$receipt_b"; loser="$receipt_a"
else printf 'Expected one receipt winner; statuses=%s,%s\n' "$status_a" "$status_b"; exit 1; fi
if ! grep -q 't' "$winner" || ! grep -q 'transfer_receipt_replay' "$loser"; then
 printf 'Receipt replay race did not fail closed.\n'; exit 1
fi

counts="$(psql -v ON_ERROR_STOP=1 -Atq -F '|' -c "
select
 (select count(*) from alert_gps_private.alert_transfer_artifact_jti_claims where grant_id='$grant' and purpose in ('attachment_ticket','attachment_request')),
 (select count(*) from alert_gps_private.alert_transfer_artifact_jti_claims where grant_id='$grant' and purpose='transfer_receipt'),
 (select count(*) from alert_gps_private.alert_transfer_receipts where grant_id='$grant');
")"
if [[ "$counts" != "2|1|1" ]]; then printf 'Unexpected durable artifact state: %s\n' "$counts"; exit 1; fi
printf 'ALERT_GPS_TRANSFER_ARTIFACTS_CONCURRENCY_PASSED claims=%s\n' "$counts"
