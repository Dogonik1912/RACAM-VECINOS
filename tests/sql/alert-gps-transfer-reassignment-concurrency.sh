#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL 17 only. Exercises both lock orderings:
# (1) reassignment locks/commits first => stale claim is denied;
# (2) claim locks/commits first => claim succeeds, reassignment applies after.
origin='transfer-reassign-origin'
destination='transfer-reassign-destination'
incident='50000000-0000-4000-8000-000000000001'
grant_one='50000000-0000-4000-8000-000000000002'
grant_two='50000000-0000-4000-8000-000000000003'
out_claim="$(mktemp)"
out_reassign="$(mktemp)"
trap 'rm -f "$out_claim" "$out_reassign"' EXIT

psql -v ON_ERROR_STOP=1 <<SQL
insert into alert_gps_private.alert_community_registry(community_slug,display_name,status)
values ('$origin','Transfer Reassign Origin','active'),
       ('$destination','Transfer Reassign Destination','active')
on conflict (community_slug) do update set status='active';
do \$\$
declare o uuid; d uuid;
begin
 select id into o from alert_gps_private.alert_community_registry where community_slug='$origin';
 select id into d from alert_gps_private.alert_community_registry where community_slug='$destination';
 insert into alert_gps_private.alert_incidents
  (issuer_community_id,incident_id,category_code,source_payload_hash)
 values (o,'$incident','race',decode(repeat('cc',32),'hex'));
 insert into alert_gps_private.alert_transfer_assignments
  (issuer_community_id,incident_id,assignment_version,destination_community_id,active)
 values (o,'$incident',9,d,true);
 insert into alert_gps_private.alert_transfer_grants
  (grant_id,issuer_community_id,destination_community_id,incident_id,assignment_version,grant_jti,expires_at)
 values
  ('$grant_one',o,d,'$incident',9,'REASSIGNGRANTJTI0001',now()+interval '90 seconds'),
  ('$grant_two',o,d,'$incident',10,'REASSIGNGRANTJTI0002',now()+interval '90 seconds');
end
\$\$;
SQL

# Case 1: reassignment owns the row lock first. Old-version claim must fail.
psql -v ON_ERROR_STOP=1 <<SQL >"$out_reassign" 2>&1 &
begin;
update alert_gps_private.alert_transfer_assignments
 set assignment_version=10
 where incident_id='$incident'
   and issuer_community_id=(select id from alert_gps_private.alert_community_registry where community_slug='$origin');
select pg_sleep(1.5);
commit;
SQL
pid_reassign=$!
sleep 0.2
status_claim=0
psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$out_claim" 2>&1 || status_claim=$?
select alert_gps_private.claim_transfer_authorization_v1(
 '$grant_one',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',9,'REASSIGNGRANTJTI0001','REASSIGNPROOFJTI0001');
SQL
wait "$pid_reassign"
if [[ "$status_claim" -eq 0 ]] || ! grep -q 'transfer_assignment_not_current' "$out_claim"; then
 printf 'Expected stale claim denial after reassignment-first; status=%s output=%s\n' "$status_claim" "$(cat "$out_claim")"
 exit 1
fi

# Case 2: claim owns the assignment lock first. Reassignment must wait until
# the atomic claim commits; the already-authorized claim remains valid.
psql -v ON_ERROR_STOP=1 <<'SQL'
create or replace function alert_gps_private.ci_transfer_claim_delay()
returns trigger language plpgsql as $$
begin
 perform pg_sleep(1.5);
 return new;
end $$;
create trigger ci_transfer_claim_delay
before insert on alert_gps_private.alert_transfer_jti_claims
for each row execute function alert_gps_private.ci_transfer_claim_delay();
SQL

psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$out_claim" 2>&1 &
select alert_gps_private.claim_transfer_authorization_v1(
 '$grant_two',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',10,'REASSIGNGRANTJTI0002','REASSIGNPROOFJTI0002');
SQL
pid_claim=$!
sleep 0.2
psql -v ON_ERROR_STOP=1 <<SQL >"$out_reassign" 2>&1 &
update alert_gps_private.alert_transfer_assignments
 set assignment_version=11
 where incident_id='$incident'
   and issuer_community_id=(select id from alert_gps_private.alert_community_registry where community_slug='$origin');
SQL
pid_update=$!
status_claim=0; wait "$pid_claim" || status_claim=$?
status_update=0; wait "$pid_update" || status_update=$?

psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger ci_transfer_claim_delay on alert_gps_private.alert_transfer_jti_claims;
drop function alert_gps_private.ci_transfer_claim_delay();
SQL

if [[ "$status_claim" -ne 0 ]] || ! grep -q 't' "$out_claim"; then
 printf 'Claim-first transaction should succeed; status=%s output=%s\n' "$status_claim" "$(cat "$out_claim")"
 exit 1
fi
if [[ "$status_update" -ne 0 ]]; then
 printf 'Waiting reassignment did not complete: %s\n' "$(cat "$out_reassign")"
 exit 1
fi

version="$(psql -v ON_ERROR_STOP=1 -Atq -c "
select assignment_version from alert_gps_private.alert_transfer_assignments
where incident_id='$incident'
 and issuer_community_id=(select id from alert_gps_private.alert_community_registry where community_slug='$origin');
")"
claims="$(psql -v ON_ERROR_STOP=1 -Atq -c "
select count(*) from alert_gps_private.alert_transfer_jti_claims where grant_id='$grant_two';
")"
if [[ "$version" != "11" || "$claims" != "2" ]]; then
 printf 'Unexpected post-race state: assignment_version=%s claims=%s\n' "$version" "$claims"
 exit 1
fi

printf 'ALERT_GPS_TRANSFER_REASSIGNMENT_RACE_PASSED reassignment_first=denied claim_first=accepted version=%s claims=%s\n' "$version" "$claims"
