-- DRAFT ONLY — DO NOT APPLY DIRECTLY.
-- RACAM Argentina / ALERTA GPS / M001 core foundation.
-- Reviewed against the current national schema inventory on 2026-12-30.
-- This file is deliberately stored under docs/sql-drafts, not supabase/migrations.
-- Requires a separately approved staging/backup/rollback procedure before execution.

begin;

create schema if not exists alert_gps_private;

-- Use a dedicated schema name and verify that it is not listed in Supabase Data API exposed schemas before any execution.
revoke all on schema alert_gps_private from public, anon, authenticated;
grant usage on schema alert_gps_private to service_role;

create table if not exists alert_gps_private.alert_community_registry (
  id uuid primary key default gen_random_uuid(),
  community_slug text not null unique,
  display_name text not null,
  status text not null default 'pending'
    check (status in ('pending','active','suspended','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists alert_gps_private.alert_community_keys (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references alert_gps_private.alert_community_registry(id),
  key_id text not null,
  algorithm text not null default 'ES256' check (algorithm = 'ES256'),
  public_jwk jsonb not null,
  not_before timestamptz not null,
  not_after timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (community_id, key_id),
  check (not_after > not_before)
);

create table if not exists alert_gps_private.alert_incidents (
  incident_id uuid primary key,
  issuer_community_id uuid not null references alert_gps_private.alert_community_registry(id),
  current_destination_community_id uuid references alert_gps_private.alert_community_registry(id),
  status text not null default 'received'
    check (status in (
      'received','national_review','assigned','community_received',
      'in_progress','resolved','rejected','reassigned'
    )),
  routing_outcome text not null default 'needs_review'
    check (routing_outcome in (
      'verified_unique_match','needs_review',
      'no_active_community','destination_unavailable'
    )),
  category_code text not null,
  public_area_label text,
  -- No reporter email, DNI, phone, exact address, or exact coordinates in M001.
  source_payload_hash bytea not null,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (issuer_community_id, incident_id),
  check (octet_length(source_payload_hash) = 32)
);

create index if not exists alert_incidents_status_received_idx
  on alert_gps_private.alert_incidents (status, received_at desc);

create table if not exists alert_gps_private.alert_event_receipts (
  id uuid primary key default gen_random_uuid(),
  issuer_community_id uuid not null references alert_gps_private.alert_community_registry(id),
  incident_id uuid not null references alert_gps_private.alert_incidents(incident_id),
  jti text not null,
  payload_sha256 bytea not null,
  result_code text not null,
  received_at timestamptz not null default now(),
  unique (issuer_community_id, jti),
  check (length(jti) between 16 and 256),
  check (octet_length(payload_sha256) = 32)
);

create table if not exists alert_gps_private.alert_incident_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references alert_gps_private.alert_incidents(incident_id),
  event_type text not null,
  from_status text,
  to_status text not null
    check (to_status in (
      'received','national_review','assigned','community_received',
      'in_progress','resolved','rejected','reassigned'
    )),
  actor_type text not null check (actor_type in ('system','national_admin','community_backend')),
  actor_ref text,
  reason_code text,
  created_at timestamptz not null default now()
);

create index if not exists alert_incident_events_incident_time_idx
  on alert_gps_private.alert_incident_events (incident_id, created_at);

create table if not exists alert_gps_private.alert_outbox (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references alert_gps_private.alert_incidents(incident_id),
  destination_community_id uuid references alert_gps_private.alert_community_registry(id),
  event_type text not null,
  event_version bigint not null default 1,
  status text not null default 'pending'
    check (status in ('pending','processing','delivered','retry','dead_letter','cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (incident_id, event_type, event_version)
);

-- Defense in depth: no direct client policies are created in this draft.
alter table alert_gps_private.alert_community_registry enable row level security;
alter table alert_gps_private.alert_community_keys enable row level security;
alter table alert_gps_private.alert_incidents enable row level security;
alter table alert_gps_private.alert_event_receipts enable row level security;
alter table alert_gps_private.alert_incident_events enable row level security;
alter table alert_gps_private.alert_outbox enable row level security;

alter table alert_gps_private.alert_community_registry force row level security;
alter table alert_gps_private.alert_community_keys force row level security;
alter table alert_gps_private.alert_incidents force row level security;
alter table alert_gps_private.alert_event_receipts force row level security;
alter table alert_gps_private.alert_incident_events force row level security;
alter table alert_gps_private.alert_outbox force row level security;

revoke all on
  alert_gps_private.alert_community_registry,
  alert_gps_private.alert_community_keys,
  alert_gps_private.alert_incidents,
  alert_gps_private.alert_event_receipts,
  alert_gps_private.alert_incident_events,
  alert_gps_private.alert_outbox
from public, anon, authenticated;
grant select, insert, update, delete on
  alert_gps_private.alert_community_registry,
  alert_gps_private.alert_community_keys,
  alert_gps_private.alert_incidents,
  alert_gps_private.alert_event_receipts,
  alert_gps_private.alert_incident_events,
  alert_gps_private.alert_outbox
to service_role;

-- NOTE: service_role is privileged and must never be exposed to clients.
-- Production functions must still validate issuer, signature, audience, purpose,
-- key validity, JTI replay, idempotency, role, and destination scope before writes.
-- Append-only enforcement, atomic receive RPC, routing mappings, storage and public
-- projection belong to subsequent reviewed migrations, not this foundation draft.

commit;
