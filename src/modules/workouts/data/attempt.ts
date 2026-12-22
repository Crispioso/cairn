export interface AttemptForm {
  exercise: string;
  setIndex: string;
  weightKg: string;
  reps: string;
}

export interface AttemptValues {
  exercise: string;
  setIndex: number;
  weightKg: number;
  reps: number;
}

export type ParseResult =
  | { ok: true; values: AttemptValues }
  | { ok: false; errors: Partial<Record<keyof AttemptForm, string>> };

function toNumber(text: string): number {
  const trimmed = text.trim().replace(',', '.');
  return trimmed === '' ? NaN : Number(trimmed);
}

/** Validate the add-attempt form. Weights can be 0 (bodyweight) but never negative. */
export function parseAttemptForm(form: AttemptForm): ParseResult {
  const errors: Partial<Record<keyof AttemptForm, string>> = {};
  const exercise = form.exercise.trim();
  const setIndex = toNumber(form.setIndex);
  const weightKg = toNumber(form.weightKg);
  const reps = toNumber(form.reps);

  if (exercise === '') errors.exercise = 'Enter an exercise';
  if (!Number.isInteger(setIndex) || setIndex < 1) errors.setIndex = 'Set must be 1 or more';
  if (!Number.isFinite(weightKg) || weightKg < 0) errors.weightKg = 'Enter a weight in kg';
  if (!Number.isInteger(reps) || reps < 0) errors.reps = 'Enter whole reps';

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, values: { exercise, setIndex, weightKg, reps } };
}

export function formatWeight(kg: number): string {
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}
