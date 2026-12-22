export interface GoalSetInput {
  weightKg: number | null;
  reps: number | null;
  note?: string | null;
}

export interface GoalRevision {
  goal: { id: string; space_id: string; variant_id: string; note: string | null };
  sets: {
    id: string;
    space_id: string;
    goal_id: string;
    set_index: number;
    weight_kg: number | null;
    reps: number | null;
    note: string | null;
  }[];
}

/**
 * The rows for one new revision of a variant's goals. Goals are never edited: saving makes a
 * new revision with every set, numbered from 1 in the order given.
 */
export function buildGoalRevision(args: {
  spaceId: string;
  variantId: string;
  sets: readonly GoalSetInput[];
  note?: string | null;
  newId?: () => string;
}): GoalRevision {
  const newId = args.newId ?? (() => crypto.randomUUID());
  if (args.sets.length === 0) throw new Error('A goal needs at least one set');
  const goalId = newId();
  return {
    goal: {
      id: goalId,
      space_id: args.spaceId,
      variant_id: args.variantId,
      note: args.note ?? null,
    },
    sets: args.sets.map((s, i) => ({
      id: newId(),
      space_id: args.spaceId,
      goal_id: goalId,
      set_index: i + 1,
      weight_kg: s.weightKg,
      reps: s.reps,
      note: s.note?.trim() ? s.note.trim() : null,
    })),
  };
}
