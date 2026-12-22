import { describe, expect, it } from 'vitest';
import { buildGoalRevision } from './goals';

describe('buildGoalRevision', () => {
  it('numbers sets from 1 and ties them to one new revision', () => {
    let n = 0;
    const rev = buildGoalRevision({
      spaceId: 's',
      variantId: 'v',
      sets: [
        { weightKg: 12.5, reps: 12 },
        { weightKg: 12.5, reps: 8, note: '  push for 1 more ' },
        { weightKg: null, reps: 5 },
      ],
      newId: () => `id${++n}`,
    });
    expect(rev.goal).toEqual({ id: 'id1', space_id: 's', variant_id: 'v', note: null });
    expect(rev.sets.map((s) => [s.set_index, s.goal_id, s.weight_kg, s.reps, s.note])).toEqual([
      [1, 'id1', 12.5, 12, null],
      [2, 'id1', 12.5, 8, 'push for 1 more'],
      [3, 'id1', null, 5, null],
    ]);
  });
  it('refuses an empty goal', () => {
    expect(() => buildGoalRevision({ spaceId: 's', variantId: 'v', sets: [] })).toThrow();
  });
});
