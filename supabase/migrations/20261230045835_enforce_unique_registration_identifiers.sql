-- Prevent concurrent duplicate registrations and identifier-format variants.
-- Existing data was audited before applying: no duplicate groups were found.
create unique index if not exists neighbor_registrations_email_ci_uidx
  on public.neighbor_registrations (lower(btrim(email)));
create unique index if not exists neighbor_registrations_dni_normalized_uidx
  on public.neighbor_registrations (regexp_replace(dni, '[^0-9]', '', 'g'));
create unique index if not exists partner_registrations_email_ci_uidx
  on public.partner_registrations (lower(btrim(email)));
create unique index if not exists partner_registrations_cuit_normalized_uidx
  on public.partner_registrations (regexp_replace(cuit, '[^0-9]', '', 'g'));
