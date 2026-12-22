# 01 · Offline sync and data

Brief 01 from the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq).

> **Decisions after review (21 December 2026)**
>
> - **A domain will be bought** for sign-in email and a stable app address (issue #3).
> - **Staging comes in during M1**, not M2. It's the backend for preview deploys and gets a smoke test after each deploy.
> - **Merging to main deploys straight to production.** main is protected, and the automated PR tests ([brief 10](10-testing-ci.md)) are the gate. On merge: staging first, then production, with an automatic app rollback if the production smoke test fails.
> - **iPhone is supported but secondary:** Safari's storage engine, an "Add to Home Screen" help screen, and WebKit in the tests. No real-device testing until someone uses one.
> - **Backups must stay private.** The repo is public, so the nightly dump can't be a GitHub Actions artifact. Anyone signed in can download those. It moves to an encrypted, private home (see [brief 11](11-monitoring-observability.md)).

## The question

How does data live on the phone, and how does it sync? Two cases matter:

- **Workouts:** one person, often with no signal at the gym. Every write must land on the device straight away and must never be lost. Every attempt is kept so history and charts can come later.
- **Shopping list:** two people, sometimes editing the same list at once, sometimes offline. Changes should show up on the other phone within a second or two when both are online.

The brief asks us to compare local-first sync engines with a hosted database that has offline support.

Shared constraints: offline first, a handful of users, running cost near zero, one builder who sometimes wants to learn.

## What the data looks like

The data shapes decide how hard sync really is, so they come first.

- **Volume is tiny.** About 4 sessions × 6 exercises × 4 sets is roughly 100 attempt rows a week, or about 5,000 a year. Every user's data together fits in a few MB. Free storage limits will not be the bottleneck.
- **Attempts are append only.** An attempt is written once and never edited, so it can't conflict. If ids are made on the device (UUIDs), offline inserts merge cleanly.
- **Goals and setup notes are edited by one person only.** With one editor, last write wins is fine.
- **Shopping list items are the only real shared editing.** Two people adding items never conflict. Ticking off and renaming the same item at once is the edge case, and last write wins *per field* is acceptable there: if we both tick "milk", it's ticked. Deletes should be soft (a `deleted_at` field) so a delete made offline can't be undone by a stale edit from the other phone.

So we don't need CRDTs or merging of collaborative text. We need three things: a durable local store, a durable outbox for writes made offline, and row-level sync with last write wins. That is a much easier problem, and every option below handles it.

## Options

### Option 1: Supabase (Postgres) + PowerSync

Supabase holds the source of truth in Postgres. PowerSync streams the rows each user is allowed to see into a SQLite database in the browser (wa-sqlite on IndexedDB or OPFS). The app reads and writes local SQLite only. Writes go into PowerSync's upload queue, and a small function we write sends them to Supabase when there's a connection. Sync streams (the successor to the older "sync rules"), written as SQL, decide who gets which rows (for example, "list items for lists I'm a member of").

| | |
|---|---|
| Ease | Medium. There are two services to set up and an upload handler to write, but both are well documented and there's an official Supabase guide. Reads are plain SQL with live queries, and there are React hooks. |
| Cost | Both free tiers fit easily. Supabase free gives 500 MB of database, 5 GB of egress and 50k MAU. PowerSync free gives 2 GB synced a month, 500 MB hosted and 50 peak connections. **The catch is pausing.** Supabase pauses free projects after a week with no activity, and PowerSync deactivates free instances after 1 to 2 weeks without activity (its own page gives both figures). Weekly gym use should keep both awake, but a holiday could pause them. Paid tiers are $25 a month for Supabase Pro and $49 a month for PowerSync Pro, which is not near zero. |
| Solidity | Solid. Both are mature, and offline writes are a core PowerSync feature, not an add-on. Postgres is portable, and the PowerSync service is open source and can be self-hosted, so there's a way out. SQL on the device suits history and charts later. |
| Fit | Supabase Auth also answers much of brief 03 (invite-only accounts) and gives a server-side place for the MTG judge (Edge Functions) and an MCP server later (M4). We used Supabase on rogy-tracker, though only online. |

### Option 2: Firebase Firestore with its offline cache

Firestore's web SDK keeps a persistent cache in IndexedDB (`persistentLocalCache` with the multi-tab manager). Queries run against the cache when offline. Writes apply locally at once and queue until the connection comes back. Real-time listeners keep both phones in step. Security rules decide access, and Firebase Auth handles sign-in.

| | |
|---|---|
| Ease | Easiest. It's one SDK with no sync layer and no upload handler to write. Offline works with a single setting. |
| Cost | The free Spark plan fits easily (about 1 GB stored and tens of thousands of reads and writes a day), and **it never pauses**. That makes it the cheapest and most hands-off option. |
| Solidity | Solid for our scale, with caveats. The offline store is a *cache* of what you've queried, not a full local database. Queries you've never run before have nothing to return offline, so the app must listen to the whole dataset it needs. Local queries are limited, and aggregations for charts happen in JS. Writes queued offline persist across reloads. Conflict handling is last write wins per field, which suits us. |
| Fit | It's a document store with Google lock-in, and leaving later means rewriting the data layer. It doesn't answer the "learn something" goal. The MTG judge would need Cloud Functions, which require the paid Blaze plan, or a separate host. |

### Option 3: A local-first engine (Dexie Cloud; Jazz as an alternative)

The device database is primary and the server only relays and backs up. Dexie Cloud is IndexedDB through Dexie.js plus a hosted sync service. It has built-in email sign-in, "realms" for sharing a set of rows with named people (which maps directly onto a shared shopping list), and conflict handling on its own. Jazz goes further: it's CRDT-based with sharing and permissions built in.

| | |
|---|---|
| Ease | Easy to start. The local database *is* the app's data layer, offline writes need no extra work, and sharing is a built-in idea instead of rules we write. |
| Cost | Dexie Cloud free covers about **3 production users** (other sources say more), and then packs of 25 seats are about $3 a month. We'd pass 3 once the playgroup joins, but $3 a month is close to zero. Jazz has a $0 Starter plan with limits we couldn't confirm, and its paid cloud starts much higher. Both can be self-hosted. |
| Solidity | Offline is the best of the three, because it's the design centre rather than an add-on. The risks are vendor size, smaller communities and less portable data. Server-side access to the data (the MCP server, the judge reading decks) goes through each vendor's API instead of plain SQL. |
| Fit | Very good for workouts and the shopping list. Weaker for M3 and M4, which want a normal server-side database. |

### Considered and dropped

- **Zero (Rocicorp):** fast and Postgres-backed, but it **rejects writes while offline**. Its docs say so, and the maintainers said in 2026 that they're focusing on online use. That rules it out for the gym.
- **InstantDB:** generous free tier with no pausing, but its offline mode is mostly a query cache, like Firestore, with less track record. It's worth a look if Option 2 appeals but lock-in to Google doesn't.
- **Hand-made sync:** Dexie locally, plus our own outbox (for example TanStack DB's `@tanstack/offline-transactions`) to Supabase. It's a good way to learn, but it's the kind of over-building the plan's risk table warns about. Any version of it should wait until after M1 is in use.

## Safe database changes and staging

This is a real pain point: changes to a live database have been hard to make safely before, and a proper staging environment on Supabase costs money. Being offline first makes it **harder**, not easier, because three versions are alive at once:

1. the server schema
2. old app code that the service worker has cached on a phone that hasn't updated yet
3. writes queued offline by that old code, which may arrive days later

So every change has to keep working with the previous app version. The pattern is **expand, then contract**:

- **Expand:** add the new column or table, and keep the old one working.
- Ship app code that uses the new one.
- Move the existing data across.
- **Contract:** remove the old column only when no client still uses it. With so few users, "a couple of weeks later" is enough.

Renames are always "add the new one, copy the data, drop the old one later", never a single `ALTER … RENAME`.

### Option 1 (Supabase + PowerSync): three layers, all free

- **Local first.** `supabase start` runs the whole Supabase stack in Docker on the laptop, and PowerSync can be self-hosted in Docker next to it. Every change is a migration file in `supabase/migrations/`, kept in git.
  - `supabase db reset` replays every migration from scratch, which proves they apply cleanly in order.
  - `supabase test db` runs pgTAP tests, which is useful for checking the access rules ("my partner can see the list but not my workouts").
  - **Never change the schema in the dashboard.** A `remote_schema.sql` pulled from a live project is a sign the live database drifted from the migrations, which is a common cause of the trouble described above. If you prototype in local Studio, `supabase db diff` turns the changes into a migration file.
- **Rehearse on real data.** A scheduled job dumps the production database every night with `supabase db dump`, encrypted and stored privately, never as an Actions artifact on this public repo. That doubles as a backup, which is worth having because the free plan has no point-in-time recovery. Before a risky migration, load last night's dump locally and run the migration against it. At our size that takes seconds and is closer to the real thing than any staging project.
- **A free staging project.** The free plan allows 2 active projects and PowerSync free allows 2 instances: exactly one production and one staging pair. On merge, GitHub Actions runs `supabase db push` to staging, smoke-tests it, then pushes to production. The staging app build (a preview deploy) points at staging. The downsides: staging will pause after a week idle (restoring it is one click), and both free Supabase slots are then in use.
- **What paying would add:** Supabase Branching (a database per pull request) needs Pro at $25 a month, plus about $0.013 per branch per hour. It's nice to have, but the three free layers cover what we need.

There's also a PowerSync advantage here. On the phone, PowerSync stores synced rows as schemaless JSON and exposes the client schema as SQLite views, so **app updates never run migrations on the device.** Columns the app doesn't know yet are stored but hidden, and removed columns just read as empty. Sync streams live in git and are deployed by CLI. Changing them makes clients re-sync, which is trivial at our size. The one thing we write ourselves is the upload handler, which must accept writes in the old shape for as long as old clients might still be queuing them.

### Hands-off: who does the work

The aim is no manual steps to run migrations or deploy. Claude Code and GitHub Actions do the work, and the one human step is reading and merging a pull request. Every layer above can be automated with free tools.

| Step | Who | How |
|---|---|---|
| Write the change | Claude Code | You describe it ("add a notes field to sets"). Claude writes the migration, updates the client schema, sync streams and upload handler together, and splits risky changes into expand and contract. |
| Test locally | Claude Code | Runs `supabase db reset` and `supabase test db`, then rehearses the migration on last night's production dump (downloaded from the backup Action). Then it opens a pull request. |
| Check the PR | GitHub Actions | Starts Supabase inside the Action and runs four checks: every migration applies from scratch, the migration applies to the latest production dump, the pgTAP tests pass, and a migration linter ([Squawk](https://squawkhq.com)) passes. Squawk flags unsafe operations like renames, drops and locking changes. |
| Approve | **You** | Read the summary and merge. This is the only manual step. |
| Deploy | GitHub Actions | On merge it runs `supabase db push` and deploys the PowerSync sync streams, to staging first, then production. The merge itself is the approval. |
| Clean up later | Claude Code, on a schedule | The contract step ("drop the old column") becomes a follow-up PR with a not-before date. A weekly scheduled Claude Code cloud task (or a GitHub issue reminder) opens it when the time comes. |
| Back up | GitHub Actions | A nightly dump, stored as an Action artifact or in a private repo. |

**What stays manual, and the limits:**

- **One-time setup.** You add secrets to GitHub once: a Supabase access token and database password for each project, plus a PowerSync token. Only you can create those. Claude can write the workflows around them.
- **Merging is yours.** Claude shouldn't approve its own changes to production. If you'd rather not review at all, the workflow could deploy automatically when every check passes, but that's not recommended for drops or data moves.
- **Local Docker.** Local testing needs Docker running on the Mac (Docker is installed). If that's a nuisance, the CI checks alone still catch most problems, just more slowly.
- **Changes that move data** (backfills, splitting a column) are worth a quick look even when the tests pass. The rehearsal on real data shows what they would do.
- **Old clients can't be seen.** Nobody, Claude included, can see writes queued on a phone that hasn't synced yet. That's why contract steps wait, and why the upload handler logs any write it rejects.
- **Read-only access for debugging.** The Supabase MCP server can give Claude Code read-only access to production for looking into problems. Changes still go through git and the pipeline, never straight in.

GitHub Actions minutes are free and unlimited on public repositories (the repo is public), so this costs nothing.

### Option 2 (Firestore): free staging, but schemaless cuts both ways

- **Staging is easy and free.** It's a second Firebase project plus the local Emulator Suite. Security rules and indexes live in git and are deployed with the Firebase CLI.
- **There are no migrations, which is also the problem.** Nothing stops a bad shape being written. Every reader has to handle every old document shape forever, or we write and run backfill scripts by hand. A `schemaVersion` field on each document helps. Safety comes from discipline and tests rather than the database.

### Option 3 (Dexie Cloud): weakest here

- The schema lives on each device (`db.version(n).upgrade(...)`), so **migrations run on the phones.** A bad one breaks a device we can't reach or roll back remotely.
- Staging is a separate Dexie Cloud database, and we couldn't confirm whether the free plan includes one.

### A free alternative with branching built in

PowerSync also works with Neon Postgres, whose free tier includes database branching (a copy of production per pull request at no cost). The price is giving up Supabase Auth and Functions and finding those elsewhere (brief 03). It's worth keeping in mind if the three-layer setup above still feels risky in practice.

## Recommendation

**Option 1: Supabase + PowerSync.**

- It handles the hard part properly: a real local SQL database with a durable upload queue, so writes at the gym are never lost.
- Postgres stays a plain, portable source of truth that the judge, charts and the MCP server can all use later without working around a sync vendor.
- One choice covers most of the core. Supabase gives data, auth (brief 03) and server functions (the judge), so there are fewer services in total.
- It builds on what was learned in rogy-tracker and adds the offline layer that project lacked.
- It has the best story for safe database changes. Migrations are typed SQL in git, tested locally and rehearsed on last night's data. A free staging project is possible. And no migrations run on the phones (see above).
- Both free tiers fit with a lot of room to spare.

The data design makes conflicts mostly go away, whichever option we pick:

1. Ids are UUIDs made on the device.
2. Attempts are insert only.
3. Deletes are soft (`deleted_at`).
4. Every syncing table has `updated_at` and `updated_by`.
5. Shopping list fields use last write wins per field, done in the upload handler as `UPDATE … SET <changed columns only>`.
6. Call `navigator.storage.persist()` on first run so Android doesn't evict the local database.

**Rules for changing the database,** in place from the first migration:

1. Every change is a migration in git, never a dashboard edit.
2. `supabase db reset` and the tests pass locally.
3. Risky changes are rehearsed on last night's production dump.
4. Changes reach staging first, then production automatically once staging's smoke test passes.
5. Changes expand, then contract. Nothing is renamed or dropped while old clients might still use it.
6. All of the above is automated. Claude Code writes and tests, GitHub Actions checks and deploys, and merging a pull request is the only manual step.

**Fallbacks:**

- If the pausing becomes a nuisance, or PowerSync setup takes more than a day or two, switch to **Option 2 (Firestore)**. It's the least effort and never pauses, at the cost of lock-in.
- Pick **Option 3 (Dexie Cloud)** instead if offline behaviour matters more than server-side SQL.

**Before committing,** do a half-day spike. Build one table end to end (`workout_attempt`), check it works in airplane mode on the Android phone as an installed PWA, and check that a write made offline reaches Postgres when the connection is back.

## Open questions

- Does the PowerSync replication connection keep a free Supabase project from pausing? Does a client syncing count as "activity" for PowerSync's own deactivation rule? If neither, we'd need a small scheduled ping, which is a bit hacky but costs nothing. The spike should check this, and the live pricing pages should be read again before we commit.
- PowerSync's pricing page gives both one week and two weeks for free-tier deactivation. Which one applies?
- Brief 02 (framework) should check that PowerSync's web SDK works with whatever we pick, including its Web Worker and wasm setup in the build and service worker caching.
- Brief 03 should confirm that Supabase Auth can be invite-only (sign-up off, users invited by email) and that sync streams can limit each module to its group.
- Is self-hosted PowerSync in Docker easy enough to run locally next to `supabase start`? If not, local development could use the free staging PowerSync instance instead. The spike should try it.
- ~~Should production deploy on merge?~~ Decided: yes, gated by PR tests and the staging smoke test.
- ~~When does staging arrive?~~ Decided: in M1. It takes the second free Supabase slot.
- Should the shopping list sort order be shared? If two people reorder it at once, we'd want fractional indexing instead of plain integers. That isn't needed on day one.

## Sources (checked 21 December 2026)

- [PowerSync pricing](https://powersync.com/pricing) and [usage and billing docs](https://docs.powersync.com/resources/usage-and-billing)
- [Supabase pricing](https://supabase.com/pricing) and [Branching billing](https://supabase.com/docs/guides/platform/manage-your-usage/branching)
- [PowerSync: implementing schema changes](https://docs.powersync.com/maintenance-ops/implementing-schema-changes) and [client architecture](https://docs.powersync.com/architecture/client-architecture)
- [Zero docs: connection status and offline](https://zero.rocicorp.dev/docs/offline) and [offline writes issue](https://bugs.rocicorp.dev/p/zero/issue/246605)
- [Dexie Cloud pricing](https://dexie.org/cloud/pricing)
- [Jazz pricing](https://jazz.tools/pricing)
- [InstantDB](https://www.instantdb.com/product/database)
- [TanStack DB offline transactions](https://tanstack.com/db/latest/docs/guides/offline-transactions)
- Firestore offline and Spark plan limits are from memory and need checking against firebase.google.com before choosing Option 2.
