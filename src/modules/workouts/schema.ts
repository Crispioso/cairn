import { column, Table, type RowType } from '@powersync/web';

/**
 * Client-side tables for workouts (brief 05). Keep in step with `supabase/migrations` and the
 * workouts section of `powersync/sync-config.yaml`. `id` is added automatically.
 *
 * Every row has `space_id` (the user's personal space for now). `created_by` and `updated_by`
 * are set by the server from the user's token, so the app may leave them out.
 */
const editable = {
  space_id: column.text,
  created_by: column.text,
  updated_by: column.text,
  created_at: column.text,
  updated_at: column.text,
  deleted_at: column.text,
};
const insertOnly = {
  space_id: column.text,
  created_by: column.text,
  created_at: column.text,
  updated_at: column.text,
  deleted_at: column.text,
};

const workout_day_type = new Table({ name: column.text, position: column.real, ...editable });

const workout_exercise = new Table({ name: column.text, notes: column.text, ...editable });

/** load_kind: 'weight' | 'bodyweight' | 'assisted'. current_goal_id: the newest goal revision. */
const workout_variant = new Table(
  {
    exercise_id: column.text,
    label: column.text,
    setup_notes: column.text,
    load_kind: column.text,
    current_goal_id: column.text,
    ...editable,
  },
  { indexes: { exercise: ['exercise_id'] } },
);

/** An exercise on a day's list; the variant is picked in the session. list: 'main' | 'backlog'. */
const workout_day_entry = new Table(
  {
    day_type_id: column.text,
    exercise_id: column.text,
    list: column.text,
    position: column.real,
    ...editable,
  },
  { indexes: { day: ['day_type_id'] } },
);

/** One revision of a variant's goals. Only the current revision syncs to the phone. */
const workout_goal = new Table(
  { variant_id: column.text, note: column.text, ...insertOnly },
  { indexes: { variant: ['variant_id'] } },
);

const workout_goal_set = new Table(
  {
    goal_id: column.text,
    set_index: column.integer,
    // numeric in Postgres; the sync stream casts it to a float for the client.
    weight_kg: column.real,
    reps: column.integer,
    note: column.text,
    ...insertOnly,
  },
  { indexes: { goal: ['goal_id'] } },
);

const workout_session = new Table(
  {
    day_type_id: column.text,
    started_at: column.text,
    ended_at: column.text,
    note: column.text,
    ...editable,
  },
  { indexes: { started: ['started_at'] } },
);

/** source: 'logged' | 'imported'. Insert-only: only deleted_at may change afterwards. */
const workout_attempt = new Table(
  {
    session_id: column.text,
    variant_id: column.text,
    set_index: column.integer,
    weight_kg: column.real,
    reps: column.integer,
    note: column.text,
    source: column.text,
    performed_at: column.text,
    ...insertOnly,
  },
  {
    indexes: {
      performed: ['performed_at'],
      latest: ['variant_id', 'set_index', 'performed_at'],
      session: ['session_id'],
    },
  },
);

export const tables = {
  workout_day_type,
  workout_exercise,
  workout_variant,
  workout_day_entry,
  workout_goal,
  workout_goal_set,
  workout_session,
  workout_attempt,
};

export type WorkoutDayType = RowType<typeof workout_day_type>;
export type WorkoutExercise = RowType<typeof workout_exercise>;
export type WorkoutVariant = RowType<typeof workout_variant>;
export type WorkoutDayEntry = RowType<typeof workout_day_entry>;
export type WorkoutGoal = RowType<typeof workout_goal>;
export type WorkoutGoalSet = RowType<typeof workout_goal_set>;
export type WorkoutSession = RowType<typeof workout_session>;
export type WorkoutAttempt = RowType<typeof workout_attempt>;
