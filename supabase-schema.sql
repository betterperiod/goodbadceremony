create table if not exists public.shared_app_state (
  id text primary key check (id = 'main'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.shared_app_state enable row level security;

grant select, insert, update on public.shared_app_state to anon, authenticated;

drop policy if exists "Anyone can read the shared state" on public.shared_app_state;
create policy "Anyone can read the shared state"
  on public.shared_app_state for select
  to anon, authenticated
  using (id = 'main');

drop policy if exists "Anyone can create the shared state" on public.shared_app_state;
create policy "Anyone can create the shared state"
  on public.shared_app_state for insert
  to anon, authenticated
  with check (id = 'main');

drop policy if exists "Anyone can update the shared state" on public.shared_app_state;
create policy "Anyone can update the shared state"
  on public.shared_app_state for update
  to anon, authenticated
  using (id = 'main')
  with check (id = 'main');
