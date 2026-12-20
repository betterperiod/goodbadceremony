create table if not exists public.shared_app_state (
  id text primary key check (id = 'main'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.shared_app_state enable row level security;

revoke all on public.shared_app_state from public, anon, authenticated;
grant select on public.shared_app_state to anon, authenticated;

drop policy if exists "Anyone can read the shared state" on public.shared_app_state;
create policy "Anyone can read the shared state"
  on public.shared_app_state for select
  to anon, authenticated
  using (id = 'main');

drop policy if exists "Anyone can create the shared state" on public.shared_app_state;
drop policy if exists "Anyone can update the shared state" on public.shared_app_state;

create table if not exists public.shared_cert_state (
  id text primary key check (id = 'main'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.shared_cert_state enable row level security;

revoke all on public.shared_cert_state from public, anon, authenticated;
grant select, insert, update on public.shared_cert_state to anon, authenticated;

drop policy if exists "Anyone can read the shared certificate" on public.shared_cert_state;
create policy "Anyone can read the shared certificate"
  on public.shared_cert_state for select
  to anon, authenticated
  using (id = 'main');

drop policy if exists "Anyone can create the shared certificate" on public.shared_cert_state;
create policy "Anyone can create the shared certificate"
  on public.shared_cert_state for insert
  to anon, authenticated
  with check (id = 'main');

drop policy if exists "Anyone can update the shared certificate" on public.shared_cert_state;
create policy "Anyone can update the shared certificate"
  on public.shared_cert_state for update
  to anon, authenticated
  using (id = 'main')
  with check (id = 'main');

insert into public.shared_cert_state (id, payload)
select 'main', payload -> 'certState'
from public.shared_app_state
where id = 'main'
  and jsonb_typeof(payload -> 'certState') = 'object'
on conflict (id) do nothing;

update public.shared_app_state
set payload = payload - 'certState'
where id = 'main'
  and payload ? 'certState';

create table if not exists public.shared_edit_auth_attempts (
  ip_hash text primary key,
  failures integer not null default 0,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.shared_edit_auth_attempts enable row level security;
revoke all on public.shared_edit_auth_attempts from public, anon, authenticated;
