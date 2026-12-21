import { column, Schema, Table } from '@powersync/web';

/**
 * Client-side schema. PowerSync stores synced rows as JSON and exposes these as SQLite views,
 * so adding a column here never needs a device migration. `id` is added automatically.
 *
 * Keep in step with supabase/migrations and powersync/sync-config.yaml.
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

export const AppSchema = new Schema({ workout_attempt });

export type Database = (typeof AppSchema)['types'];
export type WorkoutAttempt = Database['workout_attempt'];
