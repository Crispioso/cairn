-- The workouts data model (brief 05, docs/research/05-workout-data-model.md).
--
-- Rules for every table (brief 01):
--   * `id` is a UUID made on the device, so offline inserts never collide.
--   * Every row belongs to a space and carries created_by, created_at, updated_at, deleted_at.
--   * No hard deletes: deleting is setting deleted_at.
--   * Insert-only tables (goal revisions, goal sets, attempts) allow changing deleted_at only.
--   * References between workout rows also match on space_id, so a row can never point at
--     another space's data.

-- Server-side stamps. created_by/updated_by come from the caller's token, whatever the client
-- sends; with no token (the service role, e.g. the import script) the given values are kept.
create function private.stamp_row() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.created_by := old.created_by;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create function private.stamp_row_editable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.updated_by := coalesce(auth.uid(), new.updated_by, new.created_by);
  else
    new.created_by := old.created_by;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- ───────────────────────────── the library and the plan ─────────────────────────────

create table public.workout_day_type (
  id         uuid primary key,
  space_id   uuid not null references public.space (id) on delete cascade,
  name       text not null check (length(btrim(name)) > 0),
  position   double precision not null default 0,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, space_id)
);

create table public.workout_exercise (
  id         uuid primary key,
  space_id   uuid not null references public.space (id) on delete cascade,
  name       text not null check (length(btrim(name)) > 0),
  notes      text,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, space_id)
);

-- A way of doing an exercise: "black (slot 10)", "with straps", or no label at all.
-- load_kind: 'weight' (kg lifted), 'bodyweight' (weight empty, or extra kg added),
-- 'assisted' (kg of help, so lower is harder).
create table public.workout_variant (
  id              uuid primary key,
  space_id        uuid not null references public.space (id) on delete cascade,
  exercise_id     uuid not null,
  label           text,
  setup_notes     text,
  load_kind       text not null default 'weight'
                  check (load_kind in ('weight', 'bodyweight', 'assisted')),
  current_goal_id uuid, -- the newest goal revision; the only one that syncs to phones
  created_by      uuid not null,
  updated_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (id, space_id),
  foreign key (exercise_id, space_id) references public.workout_exercise (id, space_id)
);
create index workout_variant_exercise_idx on public.workout_variant (exercise_id);

-- An exercise on a day's list. The same exercise can be on several days (push and the mix day).
-- Entries point at exercises, not variants: only one variant is done per session, picked on the
-- day (defaulting to the variant of the latest attempt).
create table public.workout_day_entry (
  id          uuid primary key,
  space_id    uuid not null references public.space (id) on delete cascade,
  day_type_id uuid not null,
  exercise_id uuid not null,
  list        text not null default 'main' check (list in ('main', 'backlog')),
  position    double precision not null default 0, -- a float: moving an item changes one row
  created_by  uuid not null,
  updated_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  foreign key (day_type_id, space_id) references public.workout_day_type (id, space_id),
  foreign key (exercise_id, space_id) references public.workout_exercise (id, space_id)
);
create index workout_day_entry_day_idx on public.workout_day_entry (day_type_id);
create index workout_day_entry_exercise_idx on public.workout_day_entry (exercise_id);

-- ───────────────────────────── goals: revisions, never edited ─────────────────────────────

-- One saved version of a variant's goals. Saving goals adds a revision and moves the
-- variant's current_goal_id to it, so every change is kept.
create table public.workout_goal (
  id         uuid primary key,
  space_id   uuid not null references public.space (id) on delete cascade,
  variant_id uuid not null,
  note       text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, space_id),
  foreign key (variant_id, space_id) references public.workout_variant (id, space_id)
);
create index workout_goal_variant_idx on public.workout_goal (variant_id, created_at desc);

alter table public.workout_variant
  add foreign key (current_goal_id, space_id) references public.workout_goal (id, space_id);

create table public.workout_goal_set (
  id         uuid primary key,
  space_id   uuid not null references public.space (id) on delete cascade,
  goal_id    uuid not null,
  set_index  integer not null check (set_index >= 1),
  weight_kg  numeric(6, 2) check (weight_kg >= 0),
  reps       integer check (reps >= 0),
  note       text, -- a reminder for next time, e.g. "push for 1 more"
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (goal_id, set_index),
  foreign key (goal_id, space_id) references public.workout_goal (id, space_id)
);

-- ───────────────────────────── what actually happened ─────────────────────────────

create table public.workout_session (
  id          uuid primary key,
  space_id    uuid not null references public.space (id) on delete cascade,
  day_type_id uuid,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  note        text,
  created_by  uuid not null,
  updated_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (id, space_id),
  foreign key (day_type_id, space_id) references public.workout_day_type (id, space_id)
);
create index workout_session_started_idx on public.workout_session (space_id, started_at desc);

-- The spike's attempts table, reshaped in place (brief 05, decision 3B). Its rows were spike
-- test data, cleared with Crispin's OK. The table name stays: never rename a live table.
drop policy "Users read their own attempts" on public.workout_attempt;
drop policy "Users add their own attempts" on public.workout_attempt;
drop policy "Users soft-delete their own attempts" on public.workout_attempt;
drop trigger workout_attempt_set_updated_at on public.workout_attempt;

delete from public.workout_attempt;

alter table public.workout_attempt
  drop column user_id,
  drop column exercise,
  alter column weight_kg drop not null,
  add column space_id   uuid not null references public.space (id) on delete cascade,
  add column session_id uuid, -- empty for attempts imported from the Keep note
  add column variant_id uuid not null,
  add column note       text,
  add column source     text not null default 'logged' check (source in ('logged', 'imported')),
  add column created_by uuid not null,
  add foreign key (session_id, space_id) references public.workout_session (id, space_id),
  add foreign key (variant_id, space_id) references public.workout_variant (id, space_id);

-- "Latest" is the newest attempt per variant and set.
create index workout_attempt_latest_idx
  on public.workout_attempt (variant_id, set_index, performed_at desc);
create index workout_attempt_session_idx on public.workout_attempt (session_id);

-- ───────────────────────────── stamps ─────────────────────────────

create trigger workout_day_type_stamp before insert or update on public.workout_day_type
  for each row execute function private.stamp_row_editable();
create trigger workout_exercise_stamp before insert or update on public.workout_exercise
  for each row execute function private.stamp_row_editable();
create trigger workout_variant_stamp before insert or update on public.workout_variant
  for each row execute function private.stamp_row_editable();
create trigger workout_day_entry_stamp before insert or update on public.workout_day_entry
  for each row execute function private.stamp_row_editable();
create trigger workout_session_stamp before insert or update on public.workout_session
  for each row execute function private.stamp_row_editable();
create trigger workout_goal_stamp before insert or update on public.workout_goal
  for each row execute function private.stamp_row();
create trigger workout_goal_set_stamp before insert or update on public.workout_goal_set
  for each row execute function private.stamp_row();
create trigger workout_attempt_stamp before insert or update on public.workout_attempt
  for each row execute function private.stamp_row();

-- ───────────────────────────── access ─────────────────────────────

-- Same three policies on every table (brief 03): members of a space with workouts turned on
-- can read, insert and update. No delete policy: deletes are soft.
do $$
declare
  t text;
begin
  foreach t in array array[
    'workout_day_type', 'workout_exercise', 'workout_variant', 'workout_day_entry',
    'workout_goal', 'workout_goal_set', 'workout_session', 'workout_attempt'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "Members read" on public.%I for select to authenticated
         using (private.has_module(space_id, %L))', t, 'workouts');
    execute format(
      'create policy "Members insert" on public.%I for insert to authenticated
         with check (private.has_module(space_id, %L))', t, 'workouts');
    execute format(
      'create policy "Members update" on public.%I for update to authenticated
         using (private.has_module(space_id, %L))
         with check (private.has_module(space_id, %L))', t, 'workouts', 'workouts');
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert on public.%I to authenticated', t);
  end loop;
end
$$;

-- Which columns may change after insert. space_id, created_by and the links that define a row
-- (which exercise a variant belongs to, which day and exercise an entry is) never change.
grant update (name, position, deleted_at) on public.workout_day_type to authenticated;
grant update (name, notes, deleted_at) on public.workout_exercise to authenticated;
grant update (label, setup_notes, load_kind, current_goal_id, deleted_at)
  on public.workout_variant to authenticated;
grant update (list, position, deleted_at) on public.workout_day_entry to authenticated;
grant update (day_type_id, ended_at, note, deleted_at) on public.workout_session to authenticated;
grant update (deleted_at) on public.workout_goal to authenticated;
grant update (deleted_at) on public.workout_goal_set to authenticated;
grant update (deleted_at) on public.workout_attempt to authenticated;

alter publication powersync add table
  public.workout_day_type, public.workout_exercise, public.workout_variant,
  public.workout_day_entry, public.workout_goal, public.workout_goal_set,
  public.workout_session;
