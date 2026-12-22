/** The fields "latest" needs from an attempt. */
export interface AttemptLike {
  set_index: number | null;
  weight_kg: number | null;
  reps: number | null;
  performed_at: string | null;
  deleted_at?: string | null;
}

/**
 * The latest attempt for each set number: the newest by performed_at, ignoring deleted ones.
 * Imported attempts count, so the first session after the Keep note import shows "last time".
 */
export function latestBySet<T extends AttemptLike>(attempts: readonly T[]): Map<number, T> {
  const out = new Map<number, T>();
  for (const a of attempts) {
    if (a.deleted_at || a.set_index == null || !a.performed_at) continue;
    const seen = out.get(a.set_index);
    if (!seen || (seen.performed_at ?? '') < a.performed_at) out.set(a.set_index, a);
  }
  return out;
}

/** Latest is shown next to the goal only when it differs (CLAUDE.md, workouts rules). */
export function differsFromGoal(
  goal: { weight_kg: number | null; reps: number | null } | undefined,
  latest: { weight_kg: number | null; reps: number | null } | undefined,
): boolean {
  if (!latest) return false;
  if (!goal) return true;
  return goal.weight_kg !== latest.weight_kg || goal.reps !== latest.reps;
}
