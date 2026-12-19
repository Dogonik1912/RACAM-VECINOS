-- RACAM VECINOS initial database schema
create table if not exists public.partner_registrations (
  id uuid primary key default gen_random_uuid(),
  organization_name text not null check (char_length(organization_name) between 2 and 180),
  cuit text not null check (cuit ~ '^[0-9]{2}-?[0-9]{8}-?[0-9]$'),
  representative_name text not null check (char_length(representative_name) between 2 and 160),
  email text not null check (char_length(email) <= 254),
  phone text not null check (char_length(phone) between 6 and 40),
  coordinator_name text not null check (char_length(coordinator_name) between 2 and 160),
  document_path text,
  consent_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','reviewing','approved','rejected')),
  created_at timestamptz not null default now()
);
create table if not exists public.neighbor_registrations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 160),
  dni text not null check (dni ~ '^[0-9]{7,8}$'),
  email text not null check (char_length(email) <= 254),
  phone text not null check (char_length(phone) between 6 and 40),
  address text not null check (char_length(address) between 3 and 240),
  profile text not null check (profile in ('neighbor','radio_amateur','both')),
  callsign text check (callsign is null or char_length(callsign) <= 20),
  consent_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','reviewing','approved','rejected')),
  created_at timestamptz not null default now()
);
alter table public.partner_registrations enable row level security;
alter table public.neighbor_registrations enable row level security;
revoke all on public.partner_registrations from anon, authenticated;
revoke all on public.neighbor_registrations from anon, authenticated;
grant insert (organization_name, cuit, representative_name, email, phone, coordinator_name, consent_at)
  on public.partner_registrations to anon;
grant insert (full_name, dni, email, phone, address, profile, callsign, consent_at)
  on public.neighbor_registrations to anon;
create policy "Public may submit partner registration" on public.partner_registrations
for insert to anon with check (status = 'pending');
create policy "Public may submit neighbor registration" on public.neighbor_registrations
for insert to anon with check (status = 'pending');
create or replace function public.is_valid_cuit(input text)
returns boolean language plpgsql immutable strict as $$
declare
  digits text := regexp_replace(input, '[^0-9]', '', 'g');
  weights integer[] := array[5,4,3,2,7,6,5,4,3,2];
  total integer := 0;
  remainder integer;
  expected integer;
  i integer;
begin
  if length(digits) <> 11 then return false; end if;
  for i in 1..10 loop total := total + substring(digits from i for 1)::integer * weights[i]; end loop;
  remainder := 11 - (total % 11);
  if remainder = 11 then expected := 0;
  elsif remainder = 10 then expected := 9;
  else expected := remainder;
  end if;
  return expected = substring(digits from 11 for 1)::integer;
end;
$$;
alter table public.partner_registrations
  add constraint partner_registrations_cuit_checksum check (public.is_valid_cuit(cuit));