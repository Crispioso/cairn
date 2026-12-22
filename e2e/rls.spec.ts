import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { anon, createUser, sessionFor, type TestUser } from './helpers';

// API-level checks of the access rules, through the real Supabase API with each user's own
// token (never the service key). The full rule set is in supabase/tests (pgTAP); this proves
// the same rules hold through PostgREST. Browser-independent, so run once.
test.skip(({ browserName }) => browserName !== 'chromium', 'no browser involved');

async function clientFor(user: TestUser) {
  const client = anon();
  const { access_token, refresh_token } = await sessionFor(user);
  const { error } = await client.auth.setSession({ access_token, refresh_token });
  if (error) throw error;
  return client;
}

/** An exercise, a variant and one attempt in a user's personal space (id = user id). */
function routine(spaceId: string) {
  const exercise = { id: randomUUID(), space_id: spaceId, name: 'Row' };
  const variant = { id: randomUUID(), space_id: spaceId, exercise_id: exercise.id };
  const attempt = {
    id: randomUUID(),
    space_id: spaceId,
    variant_id: variant.id,
    set_index: 1,
    weight_kg: 40,
    reps: 8,
  };
  return { exercise, variant, attempt };
}

test('workouts row-level security through the API', async () => {
  const [alice, bob, carol] = [
    await createUser(),
    await createUser(),
    await createUser({ modules: [] }),
  ];
  const [a, b, c] = [await clientFor(alice), await clientFor(bob), await clientFor(carol)];

  // Alice writes into her own space.
  const mine = routine(alice.id);
  expect((await a.from('workout_exercise').insert(mine.exercise)).error).toBeNull();
  expect((await a.from('workout_variant').insert(mine.variant)).error).toBeNull();
  expect((await a.from('workout_attempt').insert(mine.attempt)).error).toBeNull();

  // created_by comes from her token.
  const saved = await a.from('workout_attempt').select('created_by').eq('id', mine.attempt.id);
  expect(saved.data).toEqual([{ created_by: alice.id }]);

  // Bob can't see her rows, can't write into her space, and can't touch her rows.
  expect((await b.from('workout_attempt').select('id').eq('id', mine.attempt.id)).data).toEqual([]);
  expect((await b.from('workout_exercise').insert(routine(alice.id).exercise)).error?.code).toBe(
    '42501',
  );
  await b
    .from('workout_attempt')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', mine.attempt.id);
  expect(
    (await a.from('workout_attempt').select('deleted_at').eq('id', mine.attempt.id)).data,
  ).toEqual([{ deleted_at: null }]);

  // Carol has no workouts module, so she can't add workout data even to her own space.
  expect((await c.from('workout_exercise').insert(routine(carol.id).exercise)).error?.code).toBe(
    '42501',
  );

  // Insert-only: Alice can soft-delete an attempt but not edit it or hard-delete it.
  expect(
    (await a.from('workout_attempt').update({ reps: 99 }).eq('id', mine.attempt.id)).error?.code,
  ).toBe('42501');
  const soft = await a
    .from('workout_attempt')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', mine.attempt.id);
  expect(soft.error).toBeNull();
  expect((await a.from('workout_attempt').delete().eq('id', mine.attempt.id)).error?.code).toBe(
    '42501',
  );

  // Replaying an insert (a retried upload) is harmless.
  const replay = await a
    .from('workout_attempt')
    .upsert(mine.attempt, { onConflict: 'id', ignoreDuplicates: true });
  expect(replay.error).toBeNull();

  // The app can read its own space but not change spaces or modules.
  expect((await a.from('space').select('id, kind')).data).toEqual([
    { id: alice.id, kind: 'personal' },
  ]);
  expect(
    (await a.from('space_module').insert({ space_id: alice.id, module: 'judge' })).error?.code,
  ).toBe('42501');

  // Signed-out callers get nothing.
  expect((await anon().from('workout_attempt').select('id')).error?.code).toBe('42501');
  expect((await anon().from('space').select('id')).error?.code).toBe('42501');
});
