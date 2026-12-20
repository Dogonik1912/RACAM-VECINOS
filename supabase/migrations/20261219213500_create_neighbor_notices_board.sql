create table if not exists public.neighbor_notices (
  id uuid primary key default gen_random_uuid(),
  author_email text not null check (char_length(author_email) <= 254),
  author_name text not null check (char_length(author_name) between 2 and 160),
  category text not null check (category in ('personal','community','services','lost_found','other')),
  title text not null check (char_length(title) between 5 and 120),
  body text not null check (char_length(body) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists neighbor_notices_status_created_idx on public.neighbor_notices(status, created_at desc);
create index if not exists neighbor_notices_author_created_idx on public.neighbor_notices(author_email, created_at desc);
alter table public.neighbor_notices enable row level security;
revoke all on public.neighbor_notices from anon, authenticated;
drop policy if exists "No direct client access" on public.neighbor_notices;
create policy "No direct client access" on public.neighbor_notices for all to anon, authenticated using (false) with check (false);
