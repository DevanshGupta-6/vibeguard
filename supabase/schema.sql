-- Requires Authentication > Providers > "Allow anonymous sign-ins" enabled.
-- Each browser gets an anonymous user; RLS scopes every row to its owner.
create table if not exists public.audits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  repo text not null,
  score int not null check (score between 0 and 100),
  report jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists audits_user_created_idx on public.audits (user_id, created_at desc);

alter table public.audits enable row level security;

create policy "audits_select_own" on public.audits
  for select to authenticated using (user_id = (select auth.uid()));

create policy "audits_insert_own" on public.audits
  for insert to authenticated with check (user_id = (select auth.uid()));
