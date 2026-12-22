import { db } from '../../../core/db/powersync';
import type { GoalRevision } from './goals';

/**
 * Save new goals for a variant: insert the revision and its sets, then point the variant at
 * it, in that order (the server checks the references as the writes upload). Works offline.
 */
export async function saveGoals(userId: string, revision: GoalRevision): Promise<void> {
  const now = new Date().toISOString();
  const { goal, sets } = revision;
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO workout_goal (id, space_id, variant_id, note, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [goal.id, goal.space_id, goal.variant_id, goal.note, userId, now, now],
    );
    for (const s of sets) {
      await tx.execute(
        `INSERT INTO workout_goal_set
           (id, space_id, goal_id, set_index, weight_kg, reps, note, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.id, s.space_id, s.goal_id, s.set_index, s.weight_kg, s.reps, s.note, userId, now, now],
      );
    }
    await tx.execute(
      `UPDATE workout_variant SET current_goal_id = ?, updated_at = ? WHERE id = ?`,
      [goal.id, now, goal.variant_id],
    );
  });
}
