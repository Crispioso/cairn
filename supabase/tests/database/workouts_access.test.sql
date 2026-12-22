-- Access rules for spaces and the workouts tables (brief 03, brief 05).
-- Run with `npx supabase test db` against the local backend.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- Three users. The trigger gives each a personal space whose id is the user's id.
insert into auth.users (id, email, aud, role)
values
  ('a0000000-0000-4000-8000-00000000000a', 'alice@test.local', 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-00000000000b', 'bob@test.local', 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-00000000000c', 'carol@test.local', 'authenticated', 'authenticated');

-- Alice and Bob have workouts; Carol doesn't.
insert into public.space_module (space_id, module)
values
  ('a0000000-0000-4000-8000-00000000000a', 'workouts'),
  ('b0000000-0000-4000-8000-00000000000b', 'workouts');

select is(
  (select count(*)::int from public.space_member
   where user_id = 'a0000000-0000-4000-8000-00000000000a'
     and space_id = 'a0000000-0000-4000-8000-00000000000a' and role = 'owner'),
  1, 'a new user gets a personal space they own, with the same id');

-- Helpers to act as a user, as PostgREST does.
create function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.act_as(uuid) to authenticated;

-- ─────────── Alice builds a little routine in her space ───────────
select pg_temp.act_as('a0000000-0000-4000-8000-00000000000a');

select lives_ok($$
  insert into public.workout_exercise (id, space_id, name, created_by, updated_by)
  values ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          'Cable pulldown', 'b0000000-0000-4000-8000-00000000000b',
          'b0000000-0000-4000-8000-00000000000b')
$$, 'a member with workouts can add an exercise to their space');

select is(
  (select created_by from public.workout_exercise where id = 'e0000000-0000-4000-8000-000000000001'),
  'a0000000-0000-4000-8000-00000000000a'::uuid,
  'created_by comes from the token, not from what the client sent');

select lives_ok($$
  insert into public.workout_variant (id, space_id, exercise_id, label)
  values ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          'e0000000-0000-4000-8000-000000000001', 'grey, with straps')
$$, 'created_by and updated_by may be left out');

select lives_ok($$
  insert into public.workout_day_type (id, space_id, name, position)
  values ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'Pull', 1);
  insert into public.workout_day_entry (id, space_id, day_type_id, exercise_id, list, position)
  values ('d1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
          'main', 1);
$$, 'an exercise goes on a day''s list (the variant is picked in the session)');

select lives_ok($$
  insert into public.workout_goal (id, space_id, variant_id)
  values ('90000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          'f0000000-0000-4000-8000-000000000001');
  insert into public.workout_goal_set (id, space_id, goal_id, set_index, weight_kg, reps, note)
  values ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          '90000000-0000-4000-8000-000000000001', 1, 60, 10, 'push for 1 more');
  update public.workout_variant set current_goal_id = '90000000-0000-4000-8000-000000000001'
  where id = 'f0000000-0000-4000-8000-000000000001';
$$, 'saving goals: a revision, its sets, then the variant points at it');

select lives_ok($$
  insert into public.workout_attempt (id, space_id, variant_id, set_index, weight_kg, reps, source)
  values ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
          'f0000000-0000-4000-8000-000000000001', 1, 55, 8, 'imported')
$$, 'an attempt without a session (imported)');

select throws_ok($$
  update public.workout_attempt set reps = 99 where id = 'a1000000-0000-4000-8000-000000000001'
$$, '42501', null, 'attempts are insert-only: results cannot be edited');

select throws_ok($$
  update public.workout_goal_set set reps = 12 where id = '91000000-0000-4000-8000-000000000001'
$$, '42501', null, 'goal sets are insert-only: a change is a new revision');

select lives_ok($$
  update public.workout_attempt set deleted_at = now()
  where id = 'a1000000-0000-4000-8000-000000000001'
$$, 'an attempt can be soft-deleted');

select throws_ok($$
  delete from public.workout_exercise where id = 'e0000000-0000-4000-8000-000000000001'
$$, '42501', null, 'no hard deletes');

select throws_ok($$
  update public.workout_variant set exercise_id = gen_random_uuid()
  where id = 'f0000000-0000-4000-8000-000000000001'
$$, '42501', null, 'a variant cannot be moved to another exercise');

select throws_ok($$
  update public.workout_exercise set space_id = 'b0000000-0000-4000-8000-00000000000b'
  where id = 'e0000000-0000-4000-8000-000000000001'
$$, '42501', null, 'a row cannot be moved to another space');

select lives_ok($$
  update public.workout_exercise set name = 'Cable pulldown (grey)'
  where id = 'e0000000-0000-4000-8000-000000000001'
$$, 'editable fields can be changed');

select throws_ok($$
  insert into public.space_module (space_id, module)
  values ('a0000000-0000-4000-8000-00000000000a', 'shopping')
$$, '42501', null, 'the app cannot turn modules on');

-- ─────────── Bob, another user with workouts ───────────
select pg_temp.act_as('b0000000-0000-4000-8000-00000000000b');

select is((select count(*)::int from public.workout_exercise), 0,
  'another user cannot see my exercises');
select is((select count(*)::int from public.workout_attempt), 0,
  'another user cannot see my attempts');
select is((select count(*)::int from public.space
           where id = 'a0000000-0000-4000-8000-00000000000a'), 0,
  'another user cannot see my space');

select throws_ok($$
  insert into public.workout_exercise (id, space_id, name)
  values (gen_random_uuid(), 'a0000000-0000-4000-8000-00000000000a', 'Sneaky')
$$, '42501', null, 'another user cannot write into my space');

update public.workout_exercise set name = 'Hacked'
  where id = 'e0000000-0000-4000-8000-000000000001';
select pg_temp.act_as('a0000000-0000-4000-8000-00000000000a');
select is(
  (select name from public.workout_exercise where id = 'e0000000-0000-4000-8000-000000000001'),
  'Cable pulldown (grey)', 'another user cannot change my rows');

select pg_temp.act_as('b0000000-0000-4000-8000-00000000000b');
select throws_ok($$
  insert into public.workout_variant (id, space_id, exercise_id)
  values (gen_random_uuid(), 'b0000000-0000-4000-8000-00000000000b',
          'e0000000-0000-4000-8000-000000000001')
$$, '23503', null, 'a row cannot point at another space''s data');

select is((select count(*)::int from public.space), 1, 'a user sees only their own spaces');

-- ─────────── Carol, without workouts ───────────
select pg_temp.act_as('c0000000-0000-4000-8000-00000000000c');

select throws_ok($$
  insert into public.workout_exercise (id, space_id, name)
  values (gen_random_uuid(), 'c0000000-0000-4000-8000-00000000000c', 'Squat')
$$, '42501', null, 'without the workouts module, a user cannot add workout data');

select is((select count(*)::int from public.space_module), 0,
  'carol sees that her space has no modules');

-- ─────────── Signed out ───────────
reset role;
set local role anon;
select throws_ok('select * from public.workout_exercise', '42501', null,
  'signed-out callers cannot read workouts');
select throws_ok('select * from public.space', '42501', null,
  'signed-out callers cannot read spaces');

select * from finish();
rollback;
