import { describe, expect, it } from 'vitest';
import { formatWeight, parseAttemptForm } from './attempt';

const valid = { exercise: ' Lat pulldown ', setIndex: '2', weightKg: '42,5', reps: '10' };

describe('parseAttemptForm', () => {
  it('parses and trims valid input, accepting a decimal comma', () => {
    expect(parseAttemptForm(valid)).toEqual({
      ok: true,
      values: { exercise: 'Lat pulldown', setIndex: 2, weightKg: 42.5, reps: 10 },
    });
  });
  it('allows zero weight (bodyweight)', () => {
    expect(parseAttemptForm({ ...valid, weightKg: '0' }).ok).toBe(true);
  });
  it('reports each bad field', () => {
    const result = parseAttemptForm({ exercise: ' ', setIndex: '0', weightKg: '-1', reps: '1.5' });
    expect(result).toEqual({
      ok: false,
      errors: {
        exercise: expect.any(String),
        setIndex: expect.any(String),
        weightKg: expect.any(String),
        reps: expect.any(String),
      },
    });
  });
  it('rejects empty numbers', () => {
    expect(parseAttemptForm({ ...valid, weightKg: '' }).ok).toBe(false);
  });
});

describe('formatWeight', () => {
  it('drops trailing zeros', () => {
    expect(formatWeight(40)).toBe('40');
    expect(formatWeight(42.5)).toBe('42.5');
    expect(formatWeight(42.25)).toBe('42.25');
  });
});
