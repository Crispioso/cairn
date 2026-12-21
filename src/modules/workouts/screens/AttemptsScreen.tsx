import { useQuery } from '@powersync/react';
import { useState, type FormEvent } from 'react';
import { useCurrentUser } from '../../../core/auth/authStore';
import type { WorkoutAttempt } from '../schema';
import { addAttempt } from '../data/addAttempt';
import { formatWeight, parseAttemptForm, type AttemptForm } from '../data/attempt';

const EMPTY: AttemptForm = { exercise: '', setIndex: '1', weightKg: '', reps: '' };

export function AttemptsScreen() {
  const user = useCurrentUser();
  const [form, setForm] = useState<AttemptForm>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof AttemptForm, string>>>({});
  const { data: attempts } = useQuery<WorkoutAttempt>(
    `SELECT * FROM workout_attempt
     WHERE deleted_at IS NULL
     ORDER BY performed_at DESC, created_at DESC
     LIMIT 20`,
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!user) return;
    const result = parseAttemptForm(form);
    if (!result.ok) return setErrors(result.errors);
    setErrors({});
    await addAttempt(user.userId, result.values);
    // Keep exercise and weight for the next set; bump the set number.
    setForm({ ...form, setIndex: String(result.values.setIndex + 1), reps: '' });
  }

  const field = (name: keyof AttemptForm, label: string, props: Record<string, string> = {}) => (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        aria-invalid={errors[name] ? true : undefined}
        {...props}
      />
      {errors[name] && <small className="error">{errors[name]}</small>}
    </label>
  );

  return (
    <>
      <h1>Add an attempt</h1>
      <form onSubmit={(e) => void onSubmit(e)} className="stack" noValidate>
        {field('exercise', 'Exercise', { autoComplete: 'off' })}
        <div className="row">
          {field('setIndex', 'Set', { inputMode: 'numeric' })}
          {field('weightKg', 'Weight (kg)', { inputMode: 'decimal' })}
          {field('reps', 'Reps', { inputMode: 'numeric' })}
        </div>
        <button type="submit" className="primary">
          Add attempt
        </button>
      </form>

      <h2>Recent attempts</h2>
      {attempts.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul className="list" aria-label="Recent attempts">
          {attempts.map((a) => (
            <li key={a.id} data-testid="attempt">
              <span className="grow">
                {a.exercise} <span className="muted">· set {a.set_index}</span>
              </span>
              <span>
                {formatWeight(a.weight_kg ?? 0)} kg × {a.reps}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
