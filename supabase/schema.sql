-- frame.world accounts: one row per signed-in player. Run in the Supabase SQL editor (safe to run again).
-- Uses its own table, so it can share a project with chaos.gallery. Worlds are kept by the world server, not here.

create table if not exists public.frame_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 24),
  -- The player's other preferences (keys, tools, theme…): this browser's storage keys and values.
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 100000),
  updated_at timestamptz not null default now()
);

alter table public.frame_profiles enable row level security;

drop policy if exists "read own frame profile" on public.frame_profiles;
create policy "read own frame profile" on public.frame_profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "create own frame profile" on public.frame_profiles;
create policy "create own frame profile" on public.frame_profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "update own frame profile" on public.frame_profiles;
create policy "update own frame profile" on public.frame_profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

grant select, insert, update on public.frame_profiles to authenticated;
