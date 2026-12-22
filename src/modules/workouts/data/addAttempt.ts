import { db } from '../../../core/db/powersync';
import { personalSpaceId } from '../../../core/db/schema';
import type { AttemptValues } from './attempt';

/**
 * Save one attempt to the local database, for the spike's "add an attempt" screen. The
 * exercise is found by name in the user's personal space, or created with one unlabelled
 * variant. The real session screen will pick a variant instead.
 *
 * Ids are UUIDs made here, so the write works offline and never collides with another
 * device's rows. Attempts are insert-only.
 */
export async function addAttempt(userId: string, values: AttemptValues): Promise<string> {
  const spaceId = personalSpaceId(userId);
  const now = new Date().toISOString();
  const attemptId = crypto.randomUUID();

  await db.writeTransaction(async (tx) => {
    const found = await tx.getOptional<{ variant_id: string }>(
      `SELECT v.id AS variant_id
         FROM workout_variant v JOIN workout_exercise e ON e.id = v.exercise_id
        WHERE e.space_id = ? AND e.name = ? AND e.deleted_at IS NULL AND v.deleted_at IS NULL
        ORDER BY v.created_at LIMIT 1`,
      [spaceId, values.exercise],
    );
    let variantId = found?.variant_id;
    if (!variantId) {
      const exerciseId = crypto.randomUUID();
      variantId = crypto.randomUUID();
      await tx.execute(
        `INSERT INTO workout_exercise (id, space_id, name, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [exerciseId, spaceId, values.exercise, userId, userId, now, now],
      );
      await tx.execute(
        `INSERT INTO workout_variant
           (id, space_id, exercise_id, load_kind, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, 'weight', ?, ?, ?, ?)`,
        [variantId, spaceId, exerciseId, userId, userId, now, now],
      );
    }
    await tx.execute(
      `INSERT INTO workout_attempt
         (id, space_id, variant_id, set_index, weight_kg, reps, source, performed_at,
          created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'logged', ?, ?, ?, ?)`,
      [
        attemptId,
        spaceId,
        variantId,
        values.setIndex,
        values.weightKg,
        values.reps,
        now,
        userId,
        now,
        now,
      ],
    );
  });
  return attemptId;
}
