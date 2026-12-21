import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { anon, createUser, sessionFor, type TestUser } from './helpers';

// API-level checks of the access rules, using each user's own token (never the service key).
// Browser-independent, so run once.
test.skip(({ browserName }) => browserName !== 'chromium', 'no browser involved');

async function clientFor(user: TestUser) {
  const client = anon();
  const { access_token, refresh_token } = await sessionFor(user);
  const { error } = await client.auth.setSession({ access_token, refresh_token });
  if (error) throw error;
  return client;
}

const row = (userId?: string) => ({
  id: randomUUID(),
  ...(userId ? { user_id: userId } : {}),
  exercise: 'Row',
  set_index: 1,
  weight_kg: 40,
  reps: 8,
});

test('workout_attempt row-level security', async () => {
  const [alice, bob] = [await createUser(), await createUser()];
  const [a, b] = [await clientFor(alice), await clientFor(bob)];

  const mine = row(alice.id);
  expect((await a.from('workout_attempt').insert(mine)).error).toBeNull();

  // Bob can't see Alice's row, can't write as Alice, and can't touch it.
  expect((await b.from('workout_attempt').select('id').eq('id', mine.id)).data).toEqual([]);
  expect((await b.from('workout_attempt').insert(row(alice.id))).error?.code).toBe('42501');
  await b
    .from('workout_attempt')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', mine.id);
  expect((await a.from('workout_attempt').select('deleted_at').eq('id', mine.id)).data).toEqual([
    { deleted_at: null },
  ]);

  // user_id defaults to the caller when omitted.
  const implicit = row();
  expect((await a.from('workout_attempt').insert(implicit)).error).toBeNull();
  const saved = await a.from('workout_attempt').select('user_id').eq('id', implicit.id).single();
  expect(saved.data?.user_id).toBe(alice.id);

  // Insert-only: the owner can soft-delete but not edit results or hard-delete.
  expect((await a.from('workout_attempt').update({ reps: 99 }).eq('id', mine.id)).error?.code).toBe(
    '42501',
  );
  const soft = await a
    .from('workout_attempt')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', mine.id);
  expect(soft.error).toBeNull();
  expect((await a.from('workout_attempt').delete().eq('id', mine.id)).error?.code).toBe('42501');

  // Replaying an insert (a retried upload) is harmless.
  const replay = await a
    .from('workout_attempt')
    .upsert(implicit, { onConflict: 'id', ignoreDuplicates: true });
  expect(replay.error).toBeNull();

  // Signed-out callers get nothing.
  expect((await anon().from('workout_attempt').select('id')).error?.code).toBe('42501');
});
