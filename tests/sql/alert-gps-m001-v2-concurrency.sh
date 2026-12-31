#!/usr/bin/env bash
set -euo pipefail

# Runs two independent PostgreSQL sessions against the disposable CI database.
# Both deliver the same issuer + incident + body hash, but use distinct JTIs.
incident='20000000-0000-4000-8000-000000000001'
issuer='ci-concurrency'
hash="decode(repeat('44',32),'hex')"
out_a="$(mktemp)"
out_b="$(mktemp)"
trap 'rm -f "$out_a" "$out_b"' EXIT

psql -v ON_ERROR_STOP=1 -q \
  -c "insert into alert_gps_private.alert_community_registry (community_slug,display_name,status)
      values ('$issuer','CI Concurrency','active')
      on conflict (community_slug) do update set status='active';"

# A short test-only delay at the incident insert boundary makes the two
# independent sessions overlap instead of relying on scheduler timing.
psql -v ON_ERROR_STOP=1 <<'SQL'
create or replace function alert_gps_private.ci_delay_incident_insert()
returns trigger language plpgsql as $$
begin
  perform pg_sleep(1);
  return new;
end $$;
create trigger ci_delay_incident_insert
before insert on alert_gps_private.alert_incidents
for each row execute function alert_gps_private.ci_delay_incident_insert();
SQL

# Launch at nearly the same time; separate psql processes guarantee separate sessions.
psql -v ON_ERROR_STOP=1 -Atq \
  -c "set role alert_gps_ingest;
      select alert_gps_private.receive_alert_v1(
        '$issuer','$incident','CONCURRENCYJTI0001',$hash,'test_concurrency')->>'code';" >"$out_a" &
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atq \
  -c "set role alert_gps_ingest;
      select alert_gps_private.receive_alert_v1(
        '$issuer','$incident','CONCURRENCYJTI0002',$hash,'test_concurrency')->>'code';" >"$out_b" &
pid_b=$!

wait "$pid_a"
wait "$pid_b"

psql -v ON_ERROR_STOP=1 <<'SQL'
drop trigger ci_delay_incident_insert on alert_gps_private.alert_incidents;
drop function alert_gps_private.ci_delay_incident_insert();
SQL

mapfile -t results < <(cat "$out_a" "$out_b" | sort)
if [[ "${#results[@]}" -ne 2 || "${results[0]}" != "accepted" || "${results[1]}" != "duplicate" ]]; then
  printf 'Unexpected concurrent results: [%s]\n' "$(cat "$out_a" "$out_b" | tr '\n' ' ')"
  exit 1
fi

counts="$(psql -v ON_ERROR_STOP=1 -Atq -F '|' -c "
select
  (select count(*) from alert_gps_private.alert_incidents i
   join alert_gps_private.alert_community_registry c on c.id=i.issuer_community_id
   where c.community_slug='$issuer' and i.incident_id='$incident'),
  (select count(*) from alert_gps_private.alert_incident_events e
   join alert_gps_private.alert_community_registry c on c.id=e.issuer_community_id
   where c.community_slug='$issuer' and e.incident_id='$incident'),
  (select count(*) from alert_gps_private.alert_event_receipts r
   join alert_gps_private.alert_community_registry c on c.id=r.issuer_community_id
   where c.community_slug='$issuer' and r.incident_id='$incident'),
  (select count(*) from alert_gps_private.alert_jti_claims j
   join alert_gps_private.alert_community_registry c on c.id=j.issuer_community_id
   where c.community_slug='$issuer' and j.incident_id='$incident'),
  (select count(*) from alert_gps_private.alert_event_receipts r
   join alert_gps_private.alert_community_registry c on c.id=r.issuer_community_id
   where c.community_slug='$issuer' and r.incident_id='$incident' and r.result_code='accepted'),
  (select count(*) from alert_gps_private.alert_event_receipts r
   join alert_gps_private.alert_community_registry c on c.id=r.issuer_community_id
   where c.community_slug='$issuer' and r.incident_id='$incident' and r.result_code='duplicate');
")"

if [[ "$counts" != "1|1|2|2|1|1" ]]; then
  printf 'Unexpected persisted concurrency counts: %s\n' "$counts"
  exit 1
fi

printf 'ALERT_GPS_M001_V2_CONCURRENCY_PASSED results=%s,%s counts=%s\n' "${results[0]}" "${results[1]}" "$counts"
