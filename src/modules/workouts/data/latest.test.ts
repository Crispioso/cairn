import { describe, expect, it } from 'vitest';
import { differsFromGoal, latestBySet } from './latest';

const a = (set: number, at: string, kg: number | null, reps: number, deleted?: string) => ({
  set_index: set,
  performed_at: at,
  weight_kg: kg,
  reps,
  deleted_at: deleted ?? null,
});

describe('latestBySet', () => {
  it('picks the newest attempt for each set', () => {
    const latest = latestBySet([
      a(1, '2026-12-01T10:00:00Z', 50, 10),
      a(1, '2026-12-08T10:00:00Z', 55, 8),
      a(2, '2026-12-01T10:05:00Z', 45, 11),
    ]);
    expect(latest.get(1)?.weight_kg).toBe(55);
    expect(latest.get(2)?.weight_kg).toBe(45);
    expect(latest.size).toBe(2);
  });
  it('ignores deleted attempts', () => {
    const latest = latestBySet([
      a(1, '2026-12-01T10:00:00Z', 50, 10),
      a(1, '2026-12-08T10:00:00Z', 55, 8, '2026-12-08T10:01:00Z'),
    ]);
    expect(latest.get(1)?.weight_kg).toBe(50);
  });
});

describe('differsFromGoal', () => {
  const goal = { weight_kg: 12.5, reps: 12 };
  it('hides latest when it matches the goal', () => {
    expect(differsFromGoal(goal, { weight_kg: 12.5, reps: 12 })).toBe(false);
  });
  it('shows latest when weight or reps differ', () => {
    expect(differsFromGoal(goal, { weight_kg: 10, reps: 12 })).toBe(true);
    expect(differsFromGoal(goal, { weight_kg: 12.5, reps: 11 })).toBe(true);
  });
  it('handles bodyweight sets with no weight', () => {
    expect(differsFromGoal({ weight_kg: null, reps: 5 }, { weight_kg: null, reps: 5 })).toBe(false);
  });
  it('shows nothing without a latest, and latest alone without a goal', () => {
    expect(differsFromGoal(goal, undefined)).toBe(false);
    expect(differsFromGoal(undefined, { weight_kg: 10, reps: 8 })).toBe(true);
  });
});
