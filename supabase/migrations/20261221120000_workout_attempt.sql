-- Spike table: one row per attempt at one set of one exercise.
--
-- Conflict rules (brief 01):
--   * `id` is a UUID made on the device, so offline inserts never collide.
--   * Attempts are insert-only. The only column a user may change afterwards is
--     `deleted_at` (a soft delete), so a stale edit from another phone can't undo a delete.
--   * Every row carries created_at / updated_at / deleted_at.
--
-- TODO(brief 03): spaces. Replace the per-user policies below with space-based ones
-- (`space_id`, `space_member`, the `private` helper functions) when the access schema lands.

create table public.workout_attempt (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise     text not null check (length(btrim(exercise)) > 0),
  set_index    integer not null check (set_index >= 1),
  weight_kg    numeric(6, 2) not null check (weight_kg >= 0),
  reps         integer not null check (reps >= 0),
  performed_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create index workout_attempt_user_performed_idx
  on public.workout_attempt (user_id, performed_at desc);

-- Keep updated_at honest on the server, whatever the client sends.
create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger workout_attempt_set_updated_at
  before update on public.workout_attempt
  for each row execute function public.set_updated_at();

-- Row-level security: users see and write only their own rows.
alter table public.workout_attempt enable row level security;

create policy "Users read their own attempts" on public.workout_attempt
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users add their own attempts" on public.workout_attempt
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users soft-delete their own attempts" on public.workout_attempt
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Grants: signed-in users only; no hard deletes; updates limited to the soft-delete column.
revoke all on public.workout_attempt from anon, authenticated;
grant select, insert on public.workout_attempt to authenticated;
grant update (deleted_at) on public.workout_attempt to authenticated;

-- PowerSync replicates from a publication that must be named "powersync".
create publication powersync for table public.workout_attempt;
