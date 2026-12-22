# 05 · Workout data model

Brief 05 from the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq), folded into the M1 task [Workout data model and migrations (#19)](https://github.com/Crispioso/cairn/issues/19). This is a proposal for review. No migration exists yet.

## The question

What tables does the workouts module need, so that the app can replace the Keep note on day one, and history and charts can come later without changing the shape?

Tables are the one-way door in this project. Once real data lives in them, CLAUDE.md says we never rename them, so this doc tries to get the shape right before anything is written.

## What the Keep note told us

Crispin's current routine lives in a Google Keep note. Reading it (and asking about the odd bits) gave these facts. The note itself stays out of this public repo.

- **Three day types plus a mix day.** Push, pull, and legs and abs. Each has a main list, then a line, then a backlog. There's also a weekly **mix** day: some push and some pull, with fewer exercises.
- **One exercise can be in more than one day.** Cable bicep curls are on pull and also in the push backlog. They're the same exercise with the same history.
- **One variant per exercise per session.** "Cable bicep curls, black (slot 10)" and "grey (slot 13)" sit side by side in the note, each with its own goals, but on the day Crispin does one of them, usually whichever is free. So a day's list holds **exercises**, and the variant is picked in the session, defaulting to the one used last time. Goals stay per variant.
- **Sets vary.** Usually 4, but 2, 3 and 5 all appear. The weight usually drops each set.
- **Not every set has a weight.** Pull ups and leg raises are reps only. Assisted pull ups have a weight, but it's help, so a lower number is harder.
- **kg, in steps as small as 1.25.** For example 3.75 kg.
- **Brackets are overloaded.** "50kg X 11 (55kg X 8)" means goal, then latest attempt. But brackets also hold reminders ("push for 1 more", "increase weight"), what happened ("failed at 6", "hands hurt"), and a different weight used because the usual dumbbells were taken. The app should give each of those its own place: a goal note, an attempt note, and an attempt that records the weight actually used.
- **Setup notes are free text on the variant.** For example "seat 5, overhand grip" or "lever 8, bottom leg 2, top leg 4, seat 3".
- **Goals change by hand, and the history of changes is worth keeping.** Crispin wants to see goals over time, not only the current ones.

## Decision 1: how a day's list relates to exercises

### Option A: each exercise belongs to one day

`workout_exercise.day_type_id`. Simple, and it matches "each day has a list".

- Easy. But the same exercise on two days (pull and the mix day) would need two copies with two separate histories. The mix day would copy most of push and pull. That's hacky, and splitting history later means rewriting rows.

### Option B: a library of exercises, and each day lists exercises from it (recommended)

Exercises and variants live in one library. A **day entry** row says "this exercise is on this day, in this position, in the main list or the backlog". The variant is chosen in the session.

- A little more work: one extra table, and the screens join through it. In return the mix day is just another day type whose entries point at the same exercises, so goals and history are shared. Moving something to the backlog is one field. Solid.
- Entries point at exercises, not variants, because only one variant is done per session. If they pointed at variants, two variants of one exercise could end up with different positions, or one in the main list and one in the backlog, and every new variant would need adding to each day. The screen shows one row per exercise with a variant switch, defaulting to the variant of the latest attempt.

**Recommendation: Option B.**

## Decision 2: how goals keep their history

### Option A: editable goal rows

One row per (variant, set) with the current goal. Editing overwrites it.

- Easiest, but history is lost, which Crispin doesn't want.

### Option B: editable goal rows plus a history table written by a trigger

Same as A on the device. A Postgres trigger copies the old values into `workout_goal_history` on every change.

- Easy for the app. But history is only made on the server, so it isn't on the phone until we sync it as well. Two offline edits to the same set squash into one (last write wins), and removing a set needs its own soft delete. Medium and a bit hacky.

### Option C: goal revisions, never edited (recommended)

Saving goals for a variant writes a new **revision** (`workout_goal`) with all its sets (`workout_goal_set`). Rows are never edited, only added. The current goal is the newest revision that isn't deleted.

- Medium effort. The goal editor saves the whole variant at once ("save goals"), which matches how goals change: a few sets at a time. History is complete. Going from 4 sets to 3 is just a revision with 3 sets. It follows brief 01's "insert-only" rule, like attempts. Solid.
- **Only the current revision lives on the phone.** Each variant has a `current_goal_id` pointing at its newest revision. Saving goals inserts the new revision and moves the pointer, all on the device. The sync stream sends only the revisions that a variant points at, so old ones drop off the phone after the next sync and stay on the server. M4's charts can fetch history with a stream that a chart screen subscribes to when it opens.
- Two offline edits on two phones: both revisions are kept on the server, and the pointer follows the last write. Nothing is lost.

**Recommendation: Option C.**

## Decision 3: the attempts table from the spike

The spike created `workout_attempt` in production, with a free-text `exercise`, a required weight and no session. It only holds spike test rows.

### Option A: alter it in place, keep the spike rows

Add the new columns, make the old ones optional.

- Keeps rows nobody needs, and leaves `exercise` (free text) beside `variant_id` for ever. Hacky.

### Option B: same table name, clear the spike rows, then reshape (recommended)

One migration deletes the spike rows, drops `exercise`, makes `weight_kg` optional, and adds `space_id`, `session_id`, `variant_id`, `note` and `source`. The table name stays, as CLAUDE.md requires. Phones that still hold spike rows drop them on the next sync.

- Easy and clean. **It deletes rows in production**, so it needs Crispin's OK. They're test rows from the spike, not gym data.

**Recommendation: Option B,** if Crispin agrees the spike rows can go.

## The proposed tables

Every table follows brief 01 and the module template: `id` is a UUID made on the device, plus `space_id`, `created_at`, `updated_at` and `deleted_at` (soft deletes only). Insert-only tables let the user change only `deleted_at` afterwards.

### Core: a minimal personal space (brief 03)

The access tables from brief 03, trimmed to what M1 needs. They live in the core, not the workouts module, because shopping and the judge will use them too.

| Table | Columns | Notes |
|---|---|---|
| `space` | `kind` (personal, household, playgroup), `name` | |
| `space_member` | `space_id`, `user_id`, `role` | |
| `space_module` | `space_id`, `module` | Which modules a space has turned on |

- Helpers `private.is_member(space)` and `private.has_module(space, module)`, as in brief 03.
- A trigger on `auth.users` gives every new user a personal space. The migration backfills one for existing users. Turning on a module stays a script job (service role), never the app.
- The app finds "my personal space" by querying `space` for `kind = 'personal'` where I'm a member.
- These tables are read-only to the app.

### Workouts

| Table | What a row is | Columns | Edited? |
|---|---|---|---|
| `workout_day_type` | Push, pull, legs and abs, mix | `name`, `position` | Yes |
| `workout_exercise` | An exercise | `name`, `notes` | Yes |
| `workout_variant` | A way of doing it | `exercise_id`, `label` (e.g. "black (slot 10)", may be empty), `setup_notes`, `load_kind`, `current_goal_id` | Yes |
| `workout_day_entry` | An exercise on a day's list | `day_type_id`, `exercise_id`, `list` (main or backlog), `position` | Yes |
| `workout_goal` | One revision of a variant's goals | `variant_id`, `note` | Insert-only |
| `workout_goal_set` | One set in a revision | `goal_id`, `set_index`, `weight_kg`, `reps`, `note` | Insert-only |
| `workout_session` | A visit to the gym | `day_type_id` (optional), `started_at`, `ended_at`, `note` | Yes |
| `workout_attempt` | One set actually done | `session_id`, `variant_id`, `set_index`, `weight_kg`, `reps`, `note`, `performed_at`, `source` | Insert-only |

Details:

- **`load_kind`** is `weight`, `bodyweight` or `assisted`. For `bodyweight`, `weight_kg` is empty or extra weight added. For `assisted` it's the help, so charts read "lower is better".
- **`weight_kg`** is `numeric(6,2)`, optional, and never negative. The sync streams cast it to a float for the client, as the spike does.
- **`position`** is a float, so moving an item between two others changes one row, not the whole list.
- **`source`** on attempts is `logged` or `imported`. Imported attempts come from the Keep note, dated on import day. "Latest" can use them, and charts can leave them out.
- **"Latest"** isn't stored. For each variant and set it's the newest attempt that isn't deleted, and the screen shows it only when it differs from the goal.
- **Weight used** is whatever the attempt says. If the usual dumbbells are taken, the attempt records 12.5 kg against a 12 kg goal, and "latest" shows it, so there's no need for a bracket.
- **`set_index`** starts at 1 and matches between goal sets and attempts. An attempt can go past the goal's sets, for example a fifth set when the goal has four.
- **The mix day** is a fourth `workout_day_type`. Its entries point at the same exercises as push and pull, so goals and history are shared. Goals are the same on the mix day; if tiredness means a set comes in lower, the attempt records it and "latest" shows it. A session can also add any exercise that isn't on the day's list.

### Access and sync

- **RLS:** every `workout_*` table gets brief 03's three policies with `private.has_module(space_id, 'workouts')`. There's no delete policy. Insert-only tables grant `update (deleted_at)` only.
- **Sync streams:** one per table in the workouts section of `powersync/sync-config.yaml`, each filtered to spaces where I'm a member and workouts is turned on. Goal revisions and goal sets sync only for the revision each variant's `current_goal_id` points at. Goal history isn't synced until charts need it. Core streams cover my memberships, spaces and space modules. `src/core/db/schema.ts` gets the core tables, and `src/modules/workouts/schema.ts` the workout ones.
- **Tests:** pgTAP for RLS: my rows are visible to me, not to another user, and not to a member of a space without workouts. Inserts must use a space I'm in. Insert-only tables refuse edits other than `deleted_at`. Unit tests cover the "current goal" and "latest attempt" queries. The e2e RLS test moves to the space model.

### Migrations

Two files, applied in this order:

1. `<timestamp>_core_space.sql`: space tables, helpers, the new-user trigger and the backfill, plus the `powersync` publication entries.
2. `<timestamp>_workout_model.sql`: the new workout tables, the attempts reshape (Decision 3), policies, grants and publication entries.

## Importing the Keep note

This is a separate task, [Import my current routine from the Keep note (#20)](https://github.com/Crispioso/cairn/issues/20), noted here because it shaped the model.

- A one-off script reads a local file that isn't committed. The repo is public, so Crispin's routine stays out of it.
- Before the script runs against production, Claude turns the note into a reviewable list for Crispin to check.
- Numbers outside brackets become the first goal revision. Bracketed numbers become attempts with `source = imported`. Bracketed words become goal-set notes. Notes about the whole exercise ("wrists really hurt") become variant notes.
- The banded hack squat is left out. The mix day starts empty, and Crispin fills it in the app.

## Recommendation

Exercises and variants in a library, with day entries pointing at exercises and the variant picked in the session (1B). Goals as revisions that are never edited, with only the current one on the phone (2C). Reshape the spike's attempts table in place after clearing its test rows (3B). Add a minimal personal space in the core so every table has `space_id` from day one.

## Open questions

Settled in review: the spike rows can be deleted (3B), and mix-day goals are the same as on other days.

1. **Attempts on the phone over the years.** "Latest" only needs the newest attempts, but every attempt syncs for now. A few years of sessions is still small, so a time window can wait. Tracked in [#40](https://github.com/Crispioso/cairn/issues/40), not a one-way door.
2. **Who turns on workouts for new users?** Proposed: only the owner's personal space has workouts turned on, by script. Partner and friends get it only if they ask. Not a one-way door; tracked in [#41](https://github.com/Crispioso/cairn/issues/41).
3. **Plan update.** The plan and CLAUDE.md say the day types are push, pull, and legs and abs. This adds a mix day and goal history. CLAUDE.md is updated in this PR, and the plan needs the same change.
