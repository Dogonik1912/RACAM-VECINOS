create table if not exists public.neighbor_gestiones (
  id uuid primary key default gen_random_uuid(),
  author_email text not null check (char_length(author_email) between 3 and 254),
  author_name text not null check (char_length(author_name) between 2 and 160),
  category text not null check (category in ('general','public_space','lighting','sanitation','community','services','other')),
  title text not null check (char_length(title) between 5 and 120),
  body text not null check (char_length(body) between 10 and 2500),
  status text not null default 'received' check (status in ('received','reviewing','in_progress','resolved','rejected')),
  admin_response text check (admin_response is null or char_length(admin_response) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists neighbor_gestiones_author_created_idx on public.neighbor_gestiones(author_email, created_at desc);
create index if not exists neighbor_gestiones_status_created_idx on public.neighbor_gestiones(status, created_at desc);
alter table public.neighbor_gestiones enable row level security;
revoke all on public.neighbor_gestiones from anon, authenticated;
drop policy if exists "No direct client access" on public.neighbor_gestiones;
create policy "No direct client access" on public.neighbor_gestiones for all to anon, authenticated using (false) with check (false);