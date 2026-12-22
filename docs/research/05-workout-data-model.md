# 05 · Workout data model

Brief 05 from the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq), folded into the M1 task [Workout data model and migrations (#19)](https://github.com/Crispioso/cairn/issues/19). This is a proposal for review. No migration exists yet.

## The question

What tables does the workouts module need, so that the app can replace the Keep note on day one, and history and charts can come later without changing the shape?

Tables are the one-way door in this project. Once real data lives in them, CLAUDE.md says we never rename them, so this doc tries to get the shape right before anything is written.

## What the Keep note told us

Crispin's current routine lives in a Google Keep note. Reading it (and asking about the odd bits) gave these facts. The note itself stays out of this public repo.

- **Three day types plus a mix day.** Push, pull, and legs and abs. Each has a main list, then a line, then a backlog. There's also a weekly **mix** day: some push and some pull, with fewer exercises.
- **One exercise can be in more than one day.** Cable bicep curls are on pull and also in the push backlog. They're the same exercise with the same history.
- **Variants are what you actually do.** "Cable bicep curls, black (slot 10)" and "Cable bicep curls, grey (slot 13)" sit side by side in the same main list, each with its own goals. So a day's list points at **variants**, not just exercises.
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

### Option B: a library of exercises, and each day lists variants from it (recommended)

Exercises and variants live in one library. A **day entry** row says "this variant is on this day, in this position, in the main list or the backlog".

- A little more work: one extra table, and the screens join through it. In return the mix day is just another day type whose entries point at the same variants, so goals and history are shared. Moving something to the backlog is one field. Solid.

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

- Medium effort. The goal editor saves the whole variant at once ("save goals"), which matches how goals change: a few sets at a time. History is complete and on the device. Going from 4 sets to 3 is just a revision with 3 sets. Two offline edits never conflict: both revisions are kept and the newest wins. It follows brief 01's "insert-only" rule, like attempts. Solid.
- The cost: a few extra rows per change. At one person editing goals now and then, that's nothing.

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
| `workout_variant` | A way of doing it | `exercise_id`, `label` (e.g. "black (slot 10)", may be empty), `setup_notes`, `load_kind` | Yes |
| `workout_day_entry` | A variant on a day's list | `day_type_id`, `variant_id`, `list` (main or backlog), `position` | Yes |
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
- **The mix day** is a fourth `workout_day_type`. Its entries point at the same variants as push and pull, so goals and history are shared. A session can also add any variant that isn't on the day's list.

### Access and sync

- **RLS:** every `workout_*` table gets brief 03's three policies with `private.has_module(space_id, 'workouts')`. There's no delete policy. Insert-only tables grant `update (deleted_at)` only.
- **Sync streams:** one per table in the workouts section of `powersync/sync-config.yaml`, each filtered to spaces where I'm a member and workouts is turned on. Core streams cover my memberships, spaces and space modules. `src/core/db/schema.ts` gets the core tables, and `src/modules/workouts/schema.ts` the workout ones.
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

Exercises and variants in a library, with day entries pointing at variants (1B). Goals as revisions that are never edited (2C). Reshape the spike's attempts table in place after clearing its test rows (3B). Add a minimal personal space in the core so every table has `space_id` from day one.

## Open questions

1. **Can the spike rows in production be deleted?** They're test rows. This is needed for Decision 3B.
2. **Are mix-day goals the same as on push and pull days?** This doc assumes yes: goals belong to the variant, not the day. If the mix day needs its own lighter goals, a day entry could point at its own goals, which is better decided now.
3. **Who turns on workouts for new users?** Proposed: only the owner's personal space has workouts turned on, by script. Partner and friends get it only if they ask. This isn't a one-way door, so it gets an issue rather than work now.
4. **Plan update.** The plan and CLAUDE.md say the day types are push, pull, and legs and abs. This adds a mix day and goal history. CLAUDE.md is updated in this PR, and the plan needs the same change.
