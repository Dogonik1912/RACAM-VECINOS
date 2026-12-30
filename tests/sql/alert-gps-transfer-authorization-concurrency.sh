#!/usr/bin/env bash
set -euo pipefail

# Two independent DB sessions race to consume the same grant JTI.
# PostgreSQL 17 disposable CI database only; never use hosted RACAM credentials.
origin='transfer-race-origin'
destination='transfer-race-destination'
incident='40000000-0000-4000-8000-000000000001'
grant='40000000-0000-4000-8000-000000000002'
out_a="$(mktemp)"
out_b="$(mktemp)"
trap 'rm -f "$out_a" "$out_b"' EXIT

psql -v ON_ERROR_STOP=1 <<'SQL'
insert into alert_gps_private.alert_community_registry(community_slug,display_name,status)
values ('transfer-race-origin','Transfer Race Origin','active'),
       ('transfer-race-destination','Transfer Race Destination','active')
on conflict (community_slug) do update set status='active';
SQL

psql -v ON_ERROR_STOP=1 <<SQL
do \$\$
declare
  v_origin uuid;
  v_destination uuid;
begin
  select id into v_origin from alert_gps_private.alert_community_registry where community_slug='$origin';
  select id into v_destination from alert_gps_private.alert_community_registry where community_slug='$destination';
  insert into alert_gps_private.alert_incidents
    (issuer_community_id,incident_id,category_code,source_payload_hash)
  values (v_origin,'$incident','race',decode(repeat('bb',32),'hex'));
  insert into alert_gps_private.alert_transfer_assignments
    (issuer_community_id,incident_id,assignment_version,destination_community_id,active)
  values (v_origin,'$incident',9,v_destination,true);
  insert into alert_gps_private.alert_transfer_grants
    (grant_id,issuer_community_id,destination_community_id,incident_id,
     assignment_version,grant_jti,expires_at)
  values ('$grant',v_origin,v_destination,'$incident',9,
    'TRANSFERRACEGRANTJTI0001',now()+interval '90 seconds');
end
\$\$;
SQL

# Hold the assignment row briefly so both independent sessions overlap.
psql -v ON_ERROR_STOP=1 <<'SQL'
create or replace function alert_gps_private.ci_transfer_claim_delay()
returns trigger language plpgsql as $$
begin
  perform pg_sleep(1);
  return new;
end $$;
create trigger ci_transfer_claim_delay
before insert on alert_gps_private.alert_transfer_jti_claims
for each row execute function alert_gps_private.ci_transfer_claim_delay();
SQL

psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$out_a" 2>&1 &
select alert_gps_private.claim_transfer_authorization_v1(
 '$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',9,'TRANSFERRACEGRANTJTI0001','TRANSFERRACEPROOFJTI0001',now());
SQL
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atq <<SQL >"$out_b" 2>&1 &
select alert_gps_private.claim_transfer_authorization_v1(
 '$grant',
 (select id from alert_gps_private.alert_community_registry where community_slug='$origin'),
 (select id from alert_gps_private.alert_community_registry where community_slug='$destination'),
 '$incident',9,'TRANSFERRACEGRANTJTI0001','TRANSFERRACEPROOFJTI0002',now());
SQL
pid_b=$!

status_a=0; wait "$pid_a" || status_a=$?
status_b=0; wait "$pid_b" || status_b=$?

psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger ci_transfer_claim_delay on alert_gps_private.alert_transfer_jti_claims;
drop function alert_gps_private.ci_transfer_claim_delay();
SQL

# Exactly one session may consume the grant JTI; the other must fail.
if [[ "$status_a" -eq 0 && "$status_b" -ne 0 ]]; then
  winner="$out_a"; loser="$out_b"
elif [[ "$status_b" -eq 0 && "$status_a" -ne 0 ]]; then
  winner="$out_b"; loser="$out_a"
else
  printf 'Expected exactly one successful transaction; statuses=%s,%s\n' "$status_a" "$status_b"
  exit 1
fi

if ! grep -q 't' "$winner"; then
  printf 'Winning session did not return true: %s\n' "$(cat "$winner")"
  exit 1
fi
if ! grep -q 'transfer_jti_replay' "$loser"; then
  printf 'Losing session did not fail as replay: %s\n' "$(cat "$loser")"
  exit 1
fi

counts="$(psql -v ON_ERROR_STOP=1 -Atq -F '|' -c "
select
 (select count(*) from alert_gps_private.alert_transfer_jti_claims
  where grant_id='$grant'),
 (select count(*) from alert_gps_private.alert_transfer_jti_claims
  where grant_id='$grant' and purpose='grant'),
 (select count(*) from alert_gps_private.alert_transfer_jti_claims
  where grant_id='$grant' and purpose='destination_proof');
")"
if [[ "$counts" != "2|1|1" ]]; then
  printf 'Unexpected durable claims after race: %s\n' "$counts"
  exit 1
fi

printf 'ALERT_GPS_TRANSFER_AUTHORIZATION_CONCURRENCY_PASSED claims=%s\n' "$counts"
