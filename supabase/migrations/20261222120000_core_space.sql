-- Spaces (brief 03, trimmed to what M1 needs). Every row of module data belongs to a space: a
-- group of people. M1 has only personal spaces; households and playgroups come with M2 and M3.
--
-- Rules:
--   * A personal space's id IS its owner's user id, so the app knows where to write offline
--     before its first sync.
--   * The app can only read these tables. Spaces, members and modules are changed by scripts
--     with the service role (the invite script, later), or by the trigger below.
--   * Module tables check access with private.has_module(space_id, '<module>').

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.space (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('personal', 'household', 'playgroup')),
  name       text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- `id` columns on the link tables exist because PowerSync needs one per synced row.
create table public.space_member (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references public.space (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (space_id, user_id)
);
create index space_member_user_idx on public.space_member (user_id);

-- Which modules a space has turned on. `module` matches a module's id ('workouts', ...).
create table public.space_module (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references public.space (id) on delete cascade,
  module     text not null check (module ~ '^[a-z][a-z0-9_]*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (space_id, module)
);

create trigger space_set_updated_at before update on public.space
  for each row execute function public.set_updated_at();
create trigger space_member_set_updated_at before update on public.space_member
  for each row execute function public.set_updated_at();
create trigger space_module_set_updated_at before update on public.space_module
  for each row execute function public.set_updated_at();

-- Access helpers. SECURITY DEFINER so policies can read memberships without recursive RLS.
create function private.is_member(target uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.space_member m
    where m.space_id = target and m.user_id = (select auth.uid())
  );
$$;

create function private.has_module(target uuid, mod text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.space_member m
    join public.space_module sm on sm.space_id = m.space_id
    where m.space_id = target and m.user_id = (select auth.uid()) and sm.module = mod
  );
$$;

revoke all on function private.is_member(uuid) from public;
revoke all on function private.has_module(uuid, text) from public;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_module(uuid, text) to authenticated;

-- Row-level security: read-only for signed-in users, and only what concerns them.
alter table public.space enable row level security;
alter table public.space_member enable row level security;
alter table public.space_module enable row level security;

create policy "Members read their spaces" on public.space
  for select to authenticated using (private.is_member(id));
create policy "Users read their own memberships" on public.space_member
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Members read their spaces' modules" on public.space_module
  for select to authenticated using (private.is_member(space_id));

revoke all on public.space, public.space_member, public.space_module from anon, authenticated;
grant select on public.space, public.space_member, public.space_module to authenticated;

-- Every user gets a personal space when they're created. Modules are turned on separately.
create function private.create_personal_space() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.space (id, kind, name) values (new.id, 'personal', 'Personal')
    on conflict (id) do nothing;
  insert into public.space_member (space_id, user_id, role) values (new.id, new.id, 'owner')
    on conflict (space_id, user_id) do nothing;
  return new;
end;
$$;
revoke all on function private.create_personal_space() from public;

create trigger create_personal_space after insert on auth.users
  for each row execute function private.create_personal_space();

-- Backfill: a personal space for every existing user, with workouts turned on. Everyone who
-- exists today could already use the spike's workouts screen, so this keeps what they had.
-- New users don't get workouts automatically (see issue #41).
insert into public.space (id, kind, name)
  select id, 'personal', 'Personal' from auth.users
  on conflict (id) do nothing;
insert into public.space_member (space_id, user_id, role)
  select id, id, 'owner' from auth.users
  on conflict (space_id, user_id) do nothing;
insert into public.space_module (space_id, module)
  select id, 'workouts' from auth.users
  on conflict (space_id, module) do nothing;

alter publication powersync add table public.space, public.space_member, public.space_module;
