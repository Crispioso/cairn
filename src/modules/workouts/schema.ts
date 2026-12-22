import { column, Table, type RowType } from '@powersync/web';

/**
 * Client-side tables for workouts. Keep in step with `supabase/migrations` and the workouts
 * section of `powersync/sync-config.yaml`. `id` is added automatically.
 */
const workout_attempt = new Table(
  {
    user_id: column.text,
    exercise: column.text,
    set_index: column.integer,
    // numeric in Postgres; the sync stream casts it to a float for the client.
    weight_kg: column.real,
    reps: column.integer,
    performed_at: column.text,
    created_at: column.text,
    updated_at: column.text,
    deleted_at: column.text,
  },
  { indexes: { performed: ['performed_at'] } },
);

export const tables = { workout_attempt };

/** Row type, for typing queries inside this module. */
export type WorkoutAttempt = RowType<typeof workout_attempt>;
