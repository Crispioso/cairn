import { db } from '../../../core/db/powersync';
import type { AttemptValues } from './attempt';

/**
 * Save one attempt to the local database. The id is a UUID made here, so the write works
 * offline and can never collide with another device's rows. Attempts are insert-only.
 */
export async function addAttempt(userId: string, values: AttemptValues): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO workout_attempt
       (id, user_id, exercise, set_index, weight_kg, reps, performed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, values.exercise, values.setIndex, values.weightKg, values.reps, now, now, now],
  );
  return id;
}
