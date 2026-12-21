# 11 · Monitoring and observability

Brief 11. It isn't in the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq) yet. Its scope comes from GitHub issue #14.

## The question

Merging to main deploys straight to production. PR tests are the gate (brief 10), and monitoring is the safety net for whatever gets past them. Problems happen on phones nobody can see, often offline at the gym. So how do we find out about them without anyone telling us?

The brief covers seven questions:

1. **Client errors:** how errors in the PWA are captured, including errors that happen offline and are sent later.
2. **Sync health:** upload queue depth, rejected writes, last sync time and app version for each device, and PowerSync's own health.
3. **Backend:** Supabase logs and limits, Edge Function errors, and noticing when a free project pauses or nears a limit.
4. **Deploys and uptime:** what happens when the post-deploy smoke check fails, and an external uptime check.
5. **Costs:** Claude API spend for the judge (M3), and other quotas.
6. **Alert routing:** where alerts go, how to keep them rare, and how Claude Code can be the first responder.
7. **M1 versus later:** the minimum that blocks M1 being done.

Shared constraints:

- 5 to 10 users.
- Running cost near zero, on free tiers.
- **Nothing to watch day to day and minimal manual work.**
- The repo is public.
- Android first, iPhone supported.

Builds on [brief 01](01-offline-sync.md) (Supabase + PowerSync), [brief 02](02-app-framework-hosting.md) (Vite SPA on Cloudflare Workers, deploy in GitHub Actions) and [brief 03](03-sign-in-sharing.md) (Supabase Auth, spaces, the judge Edge Function).

## What decides it

A few facts shape every answer below.

- **Almost nothing in Daybook is urgent.** The data lives on the phone. If Supabase or PowerSync is down or paused, the app still opens and still saves writes, and they sync later. A paused backend is an annoyance, not data loss. Only two things are worth an alert within minutes: **the app doesn't load**, and **a deploy broke production**. Everything else can wait a day or a week.
- **Real data loss has only two causes.** A write the server rejects, or a write stuck on a phone that never uploads. Those are the two signals to get right. Everything else is housekeeping.
- **The phones are the blind spot.** Server logs show nothing about a phone that is offline, or about a phone where a JavaScript error stops the upload. The phone has to report on itself, and it has to keep reports until it can send them.
- **The repo is public, and so is everything around it.** On a public repo, Actions logs can be read by anyone. Workflow artifacts can be downloaded by any signed-in GitHub user. Anyone can open an issue. So alert text, logs and artifacts must never contain personal data or tokens. And a Claude Code task must never act on an issue a stranger wrote.
- **Free log retention is short.** Supabase keeps API, database and function logs for 1 day on the free plan. PowerSync keeps instance logs for 24 hours. Anything we want to keep has to be copied out daily or written to our own tables.
- **Scheduled workflows on a public repo stop on their own.** GitHub turns off scheduled workflows in a public repo after 60 days with no repository activity, and there's no notification. A quiet holiday could silently stop brief 01's nightly backup and any watchdog we add.

## Decision 1: Client errors

### Option A: Sentry, free Developer plan

`@sentry/react` in the app, wrapped in `makeBrowserOfflineTransport`.

| | |
|---|---|
| Ease | Easy. Init call, an error boundary, and `@sentry/vite-plugin` in the build. About an hour. |
| Offline | Built in. The offline transport stores events in IndexedDB while offline and sends them when the connection is back. The defaults are a queue of 30 events with `flushAtStartup` off. Turn `flushAtStartup` on so a phone sends on the next open. |
| Source maps | `@sentry/vite-plugin` uploads them from CI with debug IDs, tagged with the release (`APP_VERSION`, the git SHA from brief 02). Build with `sourcemap: 'hidden'` and delete the `.map` files after upload (`sourcemaps.filesToDeleteAfterUpload`, from memory), so they aren't deployed or precached. The code is public anyway, so leaked maps would reveal nothing secret. |
| Personal data | Good controls: `sendDefaultPii: false`, a `beforeSend` hook, and server-side scrubbing with "don't store IP addresses". You still have to scrub (see below), because Supabase REST URLs in breadcrumbs carry filter values like `?name=eq.milk`. An EU data region is available. |
| Bundle | Roughly 20 to 30 KB gzipped for errors only, with no tracing or replay (from memory; measure in the build). It's precached, so the cost is paid once per update, not per open. |
| Free tier | 5,000 errors a month, 1 user, 30 days of history, plus 1 uptime monitor and 1 cron monitor. When the quota runs out, events are dropped until the month resets. **No bill**: the Developer plan can only grow by upgrading. Spike protection is on by default. 10 users won't get near 5,000 unless a loop goes wrong, and spike protection covers that. |
| Triage | Grouping, first-seen and regression detection, release tracking ("new in this deploy"), and an official MCP server (`mcp.sentry.dev`) that Claude Code can read through. |

### Option B: another hosted tracker (Bugsink or PostHog)

- **Bugsink** speaks the Sentry protocol, so the client code is Option A unchanged with a different DSN, offline transport included. The hosted free "evaluation" plan gives 15,000 events a month, 1 user and 5,000 events kept. Self-hosting is free, but it needs a server, which we don't run. It's a smaller company with fewer integrations and no MCP server that I found. **It's the best fallback if Sentry's free plan changes**, because nothing in the app has to change.
- **PostHog** gives 100,000 exceptions a month free and has error tracking with source maps. But it's an analytics product first. The SDK is bigger (from memory), and the parts we'd use are a small corner of it. I couldn't confirm that `posthog-js` keeps exceptions across an offline app restart. Product analytics on 10 friends isn't something we want either.

| | Bugsink hosted | PostHog |
|---|---|---|
| Ease | Easy (Sentry SDK) | Medium (its own SDK and setup) |
| Cost | Free, 15k events a month | Free, 100k exceptions a month |
| Offline | Sentry's offline transport | Not confirmed |
| Solidity | Young but simple | Solid company, wrong shape for us |

### Option C: our own `client_error` table in Supabase

Catch errors (`window.onerror`, `unhandledrejection`, a React error boundary) and insert them into a local table that syncs through PowerSync like any other write.

| | |
|---|---|
| Ease | Easy to start, hard to finish. Capturing errors is 50 lines. Grouping, de-duplication, mapping stack traces back to source, and noticing "new since the last deploy" are all ours to build, in the watchdog or a Claude Code task. |
| Offline | Free and very solid for most errors, because it rides on the upload queue. **But it fails exactly when it matters most.** If the wasm doesn't load, the database won't open, or the upload queue itself is stuck, the error can't be written or can't leave the phone. It needs a second path (a `localStorage` ring buffer posted straight to an RPC), and that is Option A's offline transport, built by hand. |
| Source maps | Ours to do. CI would keep each release's maps, and the triage job would symbolicate with the `source-map` package. Doable, but fiddly. |
| Personal data | Best. Nothing leaves our own database. |
| Bundle | Almost nothing. |
| Free tier | Inside Supabase's 500 MB with lots of room. |

### Recommendation

**Option A: Sentry Developer plan, errors only, EU region, with the offline transport.** It's the least to build, it handles the cases where our own sync is the thing that's broken, and Claude Code can read it through MCP. Option C's advantage is privacy, and with the scrubbing rules below the data Sentry sees is close to nothing. If Sentry's free plan stops fitting, point the same SDK at Bugsink.

**Set it up like this:**

- `Sentry.init` before React renders, with `release: APP_VERSION` and `environment: 'production' | 'staging' | 'preview'`.
- `transport: makeBrowserOfflineTransport(makeFetchTransport)`, with `flushAtStartup: true`.
- No tracing, no replay, no profiling. Errors only.
- `sendDefaultPii: false`.
- `beforeSend` and `beforeBreadcrumb`:
  - drop console breadcrumbs;
  - cut every URL down to origin plus route template (no query strings, no ids);
  - drop `fetch` and `xhr` request and response data;
  - set `user` to `{ id: <salted hash of the user id> }`, never an email.
- In Sentry project settings:
  - turn on the data scrubber;
  - turn on "prevent storing IP addresses";
  - add `email`, `token`, `access_token`, `refresh_token` and `apikey` as sensitive fields.
- Tag each event with `vfs`, `storage_persisted` and `platform` (Android or iOS). Those are the tags that explain most device-only bugs.
- Report a handled error from the PowerSync connector when an upload fails with something other than a network error, and when the database fails to open. These are the errors that matter most, and they'd never reach the server any other way.
- Upload source maps from CI on deploy (`SENTRY_AUTH_TOKEN` in secrets). Skip the upload on PRs from forks, as brief 02 already does for previews.
- The service worker itself isn't covered. It's Workbox code with very little of our own, so that's acceptable.

## Decision 2: Sync health

### What to measure

| Signal | Where it comes from | Why |
|---|---|---|
| **Upload queue depth** and age of the oldest queued write | `db.getUploadQueueStats()` on the phone. The age comes from a local note of when the queue was last empty. | A queue that only grows means writes aren't reaching the server. This is the real data-loss risk. |
| **Rejected writes** | The upload handler (brief 01) | A write the server refused is a write that's lost unless we keep it. |
| **Last sync per device** | `SyncStatus.lastSyncedAt` on the phone, plus server time when the report arrives | Shows phones that stopped syncing, and when we last heard from each one. |
| **App version per device** | `APP_VERSION` | Tells us when a contract step is safe (brief 02), and spots phones stuck on an old version. |
| **Storage health** | `navigator.storage.persisted()`, which VFS is in use, platform | An unpersisted iPhone or an IndexedDB fallback explains a lot of odd bugs. |
| **PowerSync instance health** | PowerSync dashboard and its issue alerts | Replication broken means no phone gets new data. |

### How rejected writes are handled

Brief 01 says the upload handler "logs any write it rejects". This makes that concrete. When Supabase refuses a write with a permanent error (an RLS refusal, a constraint violation or a bad shape, meaning a 4xx that isn't 401, 408 or 429):

1. Insert it into a `rejected_write` table with an RPC: user, device, app version, table, operation, row id, error code, error message and the payload as JSON. It's the user's own data, kept in our own database, so nothing is lost and it can be replayed by hand.
2. Then complete the transaction, so one bad write doesn't block the queue for ever.
3. If the RPC fails as well, keep the write in a local-only table and try again on the next sync.
4. Report a handled Sentry event with **no payload**: table, operation, error code and version only.

Network errors and 5xx responses are not rejections. They stay in the queue and PowerSync retries them.

### Options for getting device health to the server

**Option A: heartbeat through the PowerSync upload queue** (brief 02 as written). The phone writes or updates its `client_heartbeat` row locally, and PowerSync uploads it.

- Easy: it's just another synced table.
- But **it shares the queue it's meant to watch.** If the queue is stuck, the heartbeat is stuck behind it, so the server never hears "my queue has 40 items". It also adds a write to the queue every time.

**Option B: heartbeat by direct RPC when online (recommended).** After each successful sync, at most every 15 minutes, and when the app opens with a connection, the phone calls `report_heartbeat(...)` through supabase-js with the user's token. That's an upsert, one row per device. If the call fails, skip it. The next one will carry fresh numbers.

- Easy: one `security definer` function and one call.
- Solid: it doesn't depend on the upload queue, so a stuck queue shows up as `queue_count` rising while `last_seen_at` stays fresh.
- The row doesn't need to sync down to phones. It's for the watchdog and for contract checks only.

**Option C: PowerSync's dashboard only.** It shows connections and replication, but nothing per device about queues, versions or rejections. It's not enough alone, though it's useful next to A or B.

**Recommendation: Option B,** plus PowerSync's issue alerts for the instance itself.

Columns for `client_heartbeat`:

- `device_id` (a random UUID made on first run, kept in local storage), `user_id`
- `app_version`, `platform`, `browser_major`
- `vfs`, `storage_persisted`
- `last_synced_at` (client time), `last_seen_at` (server `now()`)
- `queue_count`, `queue_oldest_at`
- `sentry_queued` (the offline transport's queue size, if it can be read cheaply)

### PowerSync instance health

On the free plan:

- instance logs for 24 hours;
- usage metrics in the dashboard;
- **issue alerts** for database connection and replication problems;
- **one email rule**.

Webhooks and usage alerts need paid plans. The usage API is early access through Discord.

Use the one email rule for **replication and connection issues at Fatal**. That also gives an early warning when Supabase pauses, because replication from a paused database fails.

### Rules that turn these into alerts

| Condition | Goes to |
|---|---|
| Any new `rejected_write` row | Alert issue (daily) |
| A device seen in the last 3 days with `queue_oldest_at` more than 24 hours ago | Alert issue (daily) |
| A device not seen for 14 days or more | Weekly digest only (could be a holiday) |
| Devices seen in the last 30 days still on an old version | Weekly digest. Contract PRs check it themselves (brief 02). |
| `storage_persisted = false`, or VFS not OPFS on Android | Weekly digest |

## Decision 3: Backend

### What the free plans give us

**Supabase:**

- Logs in Studio, kept for 1 day. The Management API `logs` endpoint takes ClickHouse SQL (the old `logs.all` endpoint was due for removal on 23 September 2026), and with no time range it returns only the last minute.
- `GET /v1/projects/{ref}` returns the project `status` (`ACTIVE_HEALTHY`, `INACTIVE` and so on). `GET /v1/projects/{ref}/health` returns status per service.
- **Pausing:** a free project pauses after low activity over 7 days. Supabase emails a warning before it pauses and a confirmation after. It can be restored from the dashboard, within 90 days or a year (sources disagree).

**Supabase's MCP server:** `mcp.supabase.com/mcp?project_ref=…&read_only=true` gives read-only SQL, `query_logs` and `get_advisors`. Supabase says it's meant for development, so use it read-only and for diagnosis only.

**PowerSync:** free instances are deactivated after 1 week of inactivity. I found nothing saying it emails before deactivating.

### Edge Function errors

There are no Edge Functions in M1. The judge comes in M3, and push and MCP in M4. When they arrive:

- each function wraps its handler and writes failures to a `server_error` table (function, error class, message with no user content, request id, time);
- Sentry's Deno SDK is the alternative, but one more SDK in one more place isn't worth it at this size;
- the watchdog also counts 5xx responses per function from the logs endpoint, once a day, before the 1-day retention loses them.

### Options for knowing about pauses and quotas

**Option A: vendor emails only.** Supabase's pause warning, PowerSync's issue alert and Sentry's quota emails.

- Easy and free.
- But PowerSync's deactivation may come with no warning. And emails are easy to miss among others.

**Option B: a daily watchdog plus a gentle keep-alive (recommended).** A scheduled job (see "The watchdog" below) that once a day:

- calls the Supabase REST API, which counts as project activity (sources say API requests count, but Supabase doesn't define "activity");
- reads health views through a read-only role;
- checks database size against the 500 MB limit (`pg_database_size`);
- before M2, runs a **synthetic sync probe**: a dedicated robot user writes a probe row through Supabase and connects to PowerSync with the Node SDK, then times how long the row takes to come back down. That's an end-to-end check of the whole sync path, and it's also PowerSync client activity, so it should keep the instance awake.

Notes on Option B:

- Medium effort.
- Free.
- A daily keep-alive is a grey area rather than a breach. Supabase's docs push production work to paid plans but don't forbid it. Once a day, on a project that's used every week anyway, is modest. It mainly covers holidays.

**Option C: pay for Supabase Pro ($25 a month) and PowerSync Pro ($49 a month).** No pausing, longer logs and usage alerts. Not near zero. Only worth it if pausing keeps causing trouble.

**Recommendation: Option B,** on top of the vendor emails, which cost nothing. If a project does pause, phones keep working offline. The watchdog opens an issue, and restoring is one click by the owner. Claude can't do it unless we hand over a Management API token that can restore projects, and that token is too powerful to give a scheduled task.

**Quotas at our size.** Volume is a few MB a year (brief 01), so storage, egress, MAU, Edge Function calls and PowerSync's 2 GB a month of sync are all far off. Watching database size and Edge Function calls is enough, through the weekly digest, with an alert at 60% of a limit. PowerSync usage stays a dashboard glance, because usage alerts are paid only.

## Decision 4: Deploys and uptime

### When the post-deploy smoke check fails

Brief 10 defines the check. This brief covers what happens after it. The check should at least confirm:

- `/version.json` returns the new SHA (a tiny file emitted at build, served `no-cache`, left out of the precache);
- the shell loads;
- the Supabase and PowerSync endpoints answer.

| Option | Ease | Solidity |
|---|---|---|
| **A. Alert only** | Easy. GitHub already emails the person who triggered a failed run. | Production stays broken until someone acts. Fine for a backend problem, bad for a broken app at the gym. |
| **B. Roll the app back on its own, then alert (recommended)** | Easy. One `wrangler rollback` step, `if: failure()`. Cloudflare keeps the last 100 versions, and a version includes its static assets. | Solid, because expand, then contract (brief 01) means the previous app always works with the current schema. Phones see the rollback as just another update. **It never rolls the database back.** If the migration caused the failure, rolling back the app won't fix it, and the alert says so. |
| **C. Gradual deployment** (send a few percent of traffic to the new version first) | Medium. | Wrong fit. With 10 users "a few percent" means nobody. Cloudflare warns that split deployments with static assets can serve HTML from one version and assets from another. |

**Recommendation: Option B.** The deploy job's last steps are:

1. Run the smoke check.
2. On failure, run `wrangler rollback --message "smoke failed for <sha>"`.
3. Run the smoke check again against the rolled-back version.
4. Open an alert issue that says what failed and whether the rollback recovered.

Then fix forward with a new PR. A rollback that also fails is the one case that sends the urgent email (see routing).

### External uptime check

What can go down: the app (Cloudflare static assets, which very rarely fail), Supabase and PowerSync. If the backend is down the app still works, so it's the app URL that matters most.

| Option | Free tier | Notes |
|---|---|---|
| **Better Stack** (recommended) | 10 monitors, 10 heartbeats, 3-minute checks, email and Slack alerts, a status page | Heartbeats double as a **dead man's switch** for the watchdog and the backup job. |
| UptimeRobot | 50 monitors, 5-minute checks | Sources disagree on whether the free plan is still non-commercial only. That's irrelevant for personal use, but it shows the terms change. Heartbeats need a paid plan (from memory). |
| Cloudflare Health Checks | Not on the free plan | Pro and up only. |
| Scheduled GitHub Action | Free | Runs at most every 5 minutes, often late under load, and turns off after 60 days on a public repo. Not good for uptime. |
| Sentry uptime monitor | 1 monitor | Possible, but one place for uptime is enough. |

**Recommendation: Better Stack free** with:

- **App monitor:** `https://<app>/version.json`, expecting 200 and a SHA-shaped body. Alert only after it has been failing for at least 10 minutes.
- **Supabase monitor:** the REST root with the publishable key, if the free plan allows custom headers; otherwise the Auth health endpoint. Alert after 30 minutes, because a backend outage isn't urgent for an offline app.
- **Heartbeats:** one for the daily watchdog and one for the nightly backup. Each job pings at the end of a successful run, and a missed ping emails the owner. This covers the silent 60-day schedule shutdown.

## Decision 5: Costs

The only thing that can cost money is the judge's Claude calls (M3). Everything else is on free tiers that stop or drop data rather than bill.

| Option | Ease | Solidity |
|---|---|---|
| **A. Anthropic Console spend limit only** | Easy. | A hard backstop, but you only find out when the judge stops working. |
| **B. Spend limit plus our own `ai_usage` totals (recommended)** | Easy. Brief 03 already plans the table and the quota function. | Solid. The digest shows month-to-date spend from the tokens Claude reports. The watchdog raises an issue at 50% of our own monthly cap, and the Edge Function refuses with a friendly message at 100%, before Anthropic's limit is hit. |
| **C. Anthropic Usage and Cost API** | Medium. | Accurate, but it needs an **Admin API key** (`sk-ant-admin…`), which can manage the whole organisation. Too powerful to keep in a scheduled job for a few pounds a month. Setting spend limits through the API is early access. |

**Recommendation: Option B.**

- Create a dedicated **Daybook workspace** in the Console with its own API key and a low monthly spend limit (a few pounds to start). That limits the damage if the key leaks, and keeps the judge's spend separate from anything else on the account.
- Turn on the Console's spend notification emails if offered (from memory; check in M3).
- Our `ai_usage` table is the day-to-day view.

## Decision 6: Alert routing and Claude Code as first responder

### Principles

1. **Two levels only.**
   - **Urgent** means the app is unusable now. It goes to email with a phone notification.
   - **Everything else** becomes a GitHub issue or a line in the weekly digest.
2. **Detection is deterministic, diagnosis is Claude.** Plain SQL and API checks decide *whether* something is wrong. They're cheap, testable and never vague. Claude Code decides *why*, and proposes a fix.
3. **One issue per problem.** Each alert has a fingerprint (for example `rejected-write:shopping_item:23505`). If an open issue has that fingerprint, add a comment instead of opening a new one. Close it automatically after 7 quiet days.
4. **Nothing personal leaves the database, and nothing private lands anywhere public.**

### Where alerts go

| Option | Ease | Privacy | Noise |
|---|---|---|---|
| **A. Each vendor emails the owner** | Easiest | OK | Several inboxes' worth of formats, no de-duplication, and nothing Claude can act on. |
| **B. Alert issues in the public repo** | Easy (`GITHUB_TOKEN`) | **Poor.** Issue text, workflow logs and artifacts are public, and strangers can open look-alike issues. | Good with fingerprints. |
| **C. A private `daybook-ops` repo for alerts, digests, the watchdog and backups (recommended)** | Medium: one more repo and one fine-grained token | Good. Private issues and logs, no strangers. | Good with fingerprints. |

**Why Option C is worth the second repo:**

- **Private logs and artifacts.** This also fixes brief 01's nightly dump, which must not be an artifact on the public repo, because any signed-in GitHub user can download those.
- **Scheduled workflows don't turn off.** The 60-day shutdown applies to public repos only.
- **A safe trigger for Claude.** Only the owner and the bot can open issues there.
- **Cheap enough.** A private repo gets 2,000 free Actions minutes a month (from memory). A daily watchdog and a nightly backup use well under 100.

Fix PRs still go to the public repo, and they contain code only.

### What lands where

| Level | What | How it reaches the owner |
|---|---|---|
| **Urgent** (rare, minutes) | App URL down for 10 minutes. Smoke check failed **and** the rollback didn't recover. Watchdog or backup heartbeat missed. | Better Stack email, plus the failed deploy run's email. A Gmail filter labels these "Daybook urgent" with notifications on. Everything else from these senders is filed quietly. |
| **Alert issue** (daily, in `daybook-ops`) | New Sentry issue group or a regression. Error spike (more than 50 a day). Any rejected write. A stuck upload queue. Supabase unreachable or paused. A deploy rolled back that recovered. Database or Edge Function use over 60% of a limit. AI spend over 50% of our cap. | A GitHub notification (email or the GitHub app). Claude triages it (below). |
| **Weekly digest** (Monday) | Devices with version, last sync, queue and storage state. Error counts by release. Rejected writes this week. Database size. Function calls. AI spend. Anything still open. | One issue in `daybook-ops`, closed and replaced each week. **Reading it is optional.** |
| **Vendor emails** | Supabase pause warning. PowerSync Fatal replication alert. Sentry quota. | Gmail filter to a "Daybook" label, not urgent. The watchdog finds the same conditions anyway. |

Sentry's own alert emails stay off, so that the watchdog is the one path for errors and nothing arrives twice.

### What must never go into an issue, comment or log

- emails, names and display names;
- raw user ids or device ids (use a salted short hash such as `user·3fa2`; the salt is a secret, so the owner can map it back with SQL);
- any row data: exercises, weights, notes, shopping items, judge questions, decks;
- payloads from `rejected_write`;
- raw error messages from Postgres (they can quote values, for example `Key (name)=(milk) already exists`; give the error code and constraint name instead);
- JWTs, refresh tokens, API keys and Supabase URLs with keys.

The watchdog builds issue text from an allow-list of fields, never by dumping rows. Secrets are masked in Actions logs (`::add-mask::`).

### The watchdog

One workflow, `watchdog.yml` in `daybook-ops`, running daily at about 07:10 UK time. Its steps:

1. Connect to production Postgres as a **`watchdog` role that can only `SELECT` from a `monitoring` schema of views**. The views include `v_device_health`, `v_rejected_writes_24h`, `v_db_size` and later `v_ai_usage_month`. They expose counts, codes and hashed ids, and never module data. A leaked watchdog password then reveals almost nothing.
2. Call the Supabase REST API once. That's the keep-alive, and it proves the API is up.
3. Ask the Sentry API for issues first seen or regressed in the last 24 hours (with a token limited to read access on the one project).
4. Before M2, run the synthetic sync probe.
5. For each rule that fires, open or update an issue by fingerprint. On Mondays, write the digest.
6. Ping the Better Stack heartbeat.
7. **Optionally, fire the Claude Code triage task** for each new issue (below).

It should be about 200 lines of TypeScript run with `tsx`, plus SQL views in a migration. Claude Code writes it, and the rule thresholds live in one file.

### Claude Code as first responder

Claude Code cloud scheduled tasks (formerly "routines") run on Anthropic's cloud with chosen repos and connectors. They can start on a schedule (at most hourly), from an API call with a per-task token, or from GitHub events. They push to `claude/` branches and act **as the owner's GitHub identity**. They're a research preview, so limits may change.

**Two tasks:**

1. **Triage, fired by the watchdog through the task's API trigger** with the issue number.
   - Repos: `daybook` and `daybook-ops`.
   - Connectors: Sentry MCP, and Supabase MCP set to `read_only=true` and scoped to the production project. Remove all other connectors.
   - The task reads the issue, the Sentry event (with symbolicated stack traces) and the health views or logs. It finds the code involved and comments on the private issue with a likely cause and a confidence level.
   - If the fix is small and clear, it opens a **PR on the public repo with a code-only description** and links it from the issue. It never pastes event data, values or user details into a PR.
2. **Weekly review, on a schedule** (Monday after the digest).
   - It reads the digest and any open alert issues, closes ones that are clearly resolved, and adds a short "anything worth doing?" comment.
   - It also opens brief 01's contract PRs when `client_heartbeat` shows every recent device is on a new enough version.

**What this realistically looks like.**

- **Good at:** mapping a stack trace to a commit, spotting "started with release X", reading a rejected write's error code against the migration that added the constraint, and writing the fix PR for an obvious bug. It's not good at bugs that depend on one phone's state. It will say "need more data" more often than not, and that's fine.
- **Cost:** each run uses the owner's Claude subscription. A few runs a week is negligible. Fire only on *new* fingerprints, never on comments.
- **Guardrails:**
  - Fire it only from the watchdog (an API token kept in `daybook-ops` secrets), never from public-repo issue events. Otherwise a stranger's issue could prompt-inject a task that holds the owner's identity and production read access.
  - **Merging stays human.** The task runs as the owner, so branch protection alone can't stop it merging its own PR. The prompt must forbid merging and pushing to main. I found no way to give the owner's identity different rights inside a cloud task, so this rests on the prompt (see open questions).
  - The Supabase MCP server stays read-only. No Management API token goes into the task's environment.
- **Start small.** For the first weeks, run triage by hand ("look at ops#12") until the alerts have proved themselves. Then turn on the API trigger.

## Decision 7: What's in M1 and what can wait

**Blocks M1 "done":**

1. Sentry in the app: errors only, offline transport, scrubbing, release tagging and source maps from CI.
2. The upload handler's rejected-write path (`rejected_write` table plus a Sentry event).
3. `client_heartbeat` by direct RPC.
4. Post-deploy smoke check (brief 10) with automatic `wrangler rollback` and an alert.
5. `daybook-ops` private repo with the watchdog: health views, Sentry new issues, Supabase reachability and keep-alive, fingerprinted issues and the weekly digest.
6. Better Stack: the app monitor plus heartbeats for the watchdog and backup. Move the nightly backup into `daybook-ops`.
7. Vendor email settings: PowerSync's one rule (Fatal replication), Supabase notifications on, and the Gmail filters.

**Can wait:**

| When | What |
|---|---|
| M1, once alerts have proved themselves | Claude triage task on the API trigger, and the weekly review task |
| Before M2 | Synthetic sync probe (also the PowerSync keep-alive). Staging excluded from alerting (it pauses, and that's fine). |
| M3 | Anthropic workspace and spend limit, `ai_usage` in the digest and alerts, `server_error` table for Edge Functions, function 5xx counts from the logs endpoint |
| M4 | The same for push and MCP functions. Maybe CSP violation reports into Sentry. |
| Only if needed | Paid tiers, Sentry tracing or replay, PostHog |

## Recommendation, in short

1. **Errors:** Sentry's free plan, errors only, EU region, offline transport in IndexedDB, source maps from CI, strict scrubbing. Bugsink is the drop-in fallback.
2. **Sync health:** a `client_heartbeat` row per device by **direct RPC** (not through the queue it watches) with queue depth, oldest queued write, last sync, version and storage state. Rejected writes are saved to a `rejected_write` table so the queue never blocks and nothing is lost.
3. **Backend:** a daily watchdog in a **private `daybook-ops` repo** reads a read-only `monitoring` schema, checks Sentry and Supabase, keeps the project awake, and opens de-duplicated issues. A weekly digest replaces watching anything. Vendor emails are a quiet backup.
4. **Deploys and uptime:** a failed smoke check rolls the app back automatically with `wrangler rollback`. Better Stack watches the app URL and gives heartbeats for the watchdog and backup.
5. **Alerts:** urgent email only when the app is unusable. Everything else is a private GitHub issue that Claude Code triages, with fix PRs on the public repo that contain code only.

## Changes to briefs 01–03

- **Brief 01: backups.** The nightly `supabase db dump` must not be stored as an Actions artifact on the public repo. Any signed-in GitHub user can download those, and the logs are public. Run it in the private `daybook-ops` repo instead, and ping a Better Stack heartbeat when it succeeds.
- **Brief 01: schedules.** Scheduled workflows on a public repo turn off after 60 days with no activity, silently. Brief 01's weekly "contract" reminder and nightly backup should run from `daybook-ops`, or from a Claude Code scheduled task.
- **Brief 01: upload handler.** "Logs rejected writes" becomes: save them to `rejected_write` by RPC, complete the transaction so the queue doesn't block, keep a local copy if that fails, and send a Sentry event with no payload. Only permanent 4xx errors count as rejections.
- **Brief 01: pausing.** The open question about keep-alive gets an answer: a daily REST call from the watchdog, and before M2 a synthetic PowerSync client. Neither is proven to count as activity, so the spike should still check.
- **Brief 02: heartbeat.** Send `client_heartbeat` by **direct RPC, not through PowerSync**, and add queue and storage columns. Through the queue, a stuck queue would hide itself.
- **Brief 02: version and rollback.** Emit `/version.json` (no-cache, left out of the precache) for the smoke check and uptime monitor. Rollback becomes automatic when the smoke check fails, not only a manual step. Add `@sentry/react` and `@sentry/vite-plugin` to the package list, and build with `sourcemap: 'hidden'`.
- **Brief 03: judge.** Use a dedicated Anthropic workspace with its own key and spend limit. `ai_usage` feeds the digest and the 50% alert. Edge Functions write failures to a `server_error` table.
- **Brief 03: Actions logs are public.** That applies to the invite workflow's logs too. Masking the email (as brief 03 says) is required, not optional, or move the invite workflow to `daybook-ops`.

## Open questions

- **What counts as "activity"** for Supabase's pause rule and PowerSync's deactivation rule? Does a daily REST call keep Supabase awake? Does a Node SDK client keep PowerSync awake? Does PowerSync warn before it deactivates? The spike, or a support question, should settle it.
- **Merging by Claude.** Cloud tasks act as the owner, so branch protection can't tell them apart. Is a prompt rule enough? The alternative is a separate bot GitHub account for Claude with write access but no merge rights. That's more setup but solid.
- **A second repo.** Is `daybook-ops` acceptable, or would the owner rather keep everything in one public repo and accept stricter text rules (Option B)?
- **Supabase restore by Claude.** Should a restore ever be automatic? It would need a Management API token with project rights in a scheduled job. My view is no: a paused project is an annoyance, not an emergency.
- **Better Stack custom headers.** Can the free plan's monitors send the Supabase `apikey` header? If not, which Supabase endpoint answers without a key?
- **PowerSync cloud health URL.** Is there a public liveness endpoint for a cloud instance, as there is for self-hosted (`/probes/liveness`, from memory)? If so, add a monitor.
- **Sentry offline queue size.** Is 30 events enough after a long offline session? It probably is, because errors repeat, but `maxQueueSize` is cheap to raise.
- **iPhone.** Safari may evict data from sites that aren't installed after 7 days unused (from memory). The heartbeat's `storage_persisted` and `platform` columns will show whether this bites anyone in M2 or M3.

## Build notes

In order. **M1** marks the minimum that blocks M1 being done.

1. **M1: Sentry project.** EU region, scrubbing settings, IP storage off. The owner creates the account and an auth token, which goes in GitHub secrets.
2. **M1: Sentry in the app.** `src/core/observability/` with init, the offline transport, `beforeSend` and `beforeBreadcrumb`, an error boundary, and tags (`vfs`, `storage_persisted`, `platform`). `@sentry/vite-plugin` in `vite.config.ts`, with the upload on deploy only.
3. **M1: Monitoring schema migration.** Tables `client_heartbeat` and `rejected_write`. RPCs `report_heartbeat()` and `report_rejected_write()` (`security definer`, own user only). A `monitoring` schema of views. A `watchdog` role with `SELECT` on `monitoring` only. pgTAP tests prove the `watchdog` role can't read module tables.
4. **M1: Client wiring.** The heartbeat call (after sync, every 15 minutes at most, on open), and the upload handler's rejected-write path with its local-only fallback table.
5. **M1: `/version.json`** emitted at build, `no-cache` in `_headers`, left out of the precache.
6. **M1: Deploy job additions** in `deploy.yml`: smoke check (brief 10), then on failure `wrangler rollback`, re-check, and open an issue in `daybook-ops` (fine-grained token with issues write on that repo only).
7. **M1: `daybook-ops` private repo.** Move `backup.yml` there. Add `watchdog.yml` and `scripts/watchdog.ts` with rules in one file, fingerprints, the text allow-list and the Monday digest. Secrets: watchdog database URL, Sentry read token, Supabase publishable key, heartbeat URLs, hash salt.
8. **M1: Better Stack.** App monitor, Supabase monitor, watchdog and backup heartbeats, email to the owner. Gmail filters for "Daybook urgent" and "Daybook".
9. **M1: Vendor settings.** PowerSync email rule (Fatal replication and connection). Check Supabase project notifications are on. Sentry alert emails off.
10. **M1, not blocking: Claude triage task** with an API trigger fired by the watchdog, connectors limited to Sentry and Supabase (read-only), and a prompt with the no-merge and no-personal-data rules. **Weekly review task.** Run by hand first.
11. **Before M2: Synthetic sync probe** (robot user, Node SDK, replication lag in the digest).
12. **M3:** Anthropic workspace, key and spend limit. `ai_usage` views and the 50% rule. `server_error` table and a wrapper for Edge Functions. Function 5xx counts from the logs endpoint.
13. **M4:** Apply the same to push and MCP functions.

## Sources (checked 21 December 2026)

- Sentry: [pricing](https://sentry.io/pricing/) (Developer plan: 5k errors, 1 user, 1 uptime and 1 cron monitor, no spend controls); [quota management](https://docs.sentry.io/pricing/quotas/) and [spike protection](https://docs.sentry.io/pricing/quotas/spike-protection) (events dropped when the quota is used up; Developer must upgrade to grow); [offline caching](https://docs.sentry.io/platforms/javascript/best-practices/offline-caching/) and [transports](https://docs.sentry.io/platforms/javascript/guides/react/configuration/transports/) (`makeBrowserOfflineTransport`, IndexedDB, queue size 30, `flushAtStartup`); [Sentry MCP server](https://github.com/getsentry/sentry-mcp).
- Bugsink: [hosted pricing](https://www.bugsink.com/blog/new-hosted-pricing/) and [homepage](https://bugsink.com/). The free 15k evaluation plan figures come from third-party listings ([Toolradar](https://toolradar.com/tools/bugsink/pricing)); one directory says 5k. Check before relying on them.
- PostHog: [error tracking pricing](https://posthog.com/docs/error-tracking/pricing) (100k exceptions free).
- PowerSync: [monitoring and alerting](https://docs.powersync.com/maintenance-ops/monitoring-and-alerting.md) (free: 24-hour logs, issue alerts, one email rule; webhooks and usage alerts paid); [pricing](https://powersync.com/pricing) (deactivation after 1 week); [production readiness guide](https://docs.powersync.com/maintenance-ops/production-readiness-guide) and [web SDK `SyncStatus`](https://powersync-ja.github.io/powersync-js/web-sdk/classes/SyncStatus) and [`PowerSyncDatabase.getUploadQueueStats`](https://powersync-ja.github.io/powersync-js/web-sdk/classes/PowerSyncDatabase).
- Supabase: [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) (7 days, warning and confirmation emails); [logs](https://supabase.com/docs/guides/telemetry/logs) (1-day free retention); [Management API logs restrictions](https://supabase.com/changelog/34634-supabase-management-api-get-logs-restrictions) and [`logs.all` migration](https://supabase.com/changelog/48235-migration-of-supabase-management-api-logs-all-analytics-endpoint-to-logs-endpoint); [get project](https://supabase.com/docs/reference/api/v1-get-project) and [service health](https://supabase.com/docs/reference/api/v1-get-services-health); [MCP server](https://supabase.com/docs/guides/ai-tools/mcp) (`read_only`, `project_ref`, `query_logs`, `get_advisors`); [status incident on resume deadlines](https://status.supabase.com/incidents/v0qk7t3y3c5j) (90 days versus the docs' 1 year).
- Cloudflare: [Workers rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) and [100-version rollback limit](https://developers.cloudflare.com/changelog/post/2025-09-11-increased-version-rollback-limit/); [gradual deployments](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/) (static asset mismatch warning); [Health Checks](https://developers.cloudflare.com/health-checks/) (not on Free).
- Uptime: [Better Stack](https://betterstack.com/uptime) (10 monitors, 10 heartbeats, 3-minute checks free); [UptimeRobot pricing](https://uptimerobot.com/pricing/) (50 monitors, 5-minute); [HostTracker on UptimeRobot terms](https://www.host-tracker.com/blog/uptimerobot-alternative) and [DEV article](https://dev.to/r0tten0x/uptimerobot-free-plan-in-2026-the-limits-thatll-actually-bite-you-445g), which disagree on commercial use.
- GitHub: [disabling and enabling workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows) (60-day shutdown in public repos); [downloading workflow artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) (signed-in users with read access, which is everyone on a public repo).
- Claude Code: [cloud scheduled tasks](https://code.claude.com/docs/en/routines) (triggers, hourly minimum, API `/fire` trigger, `claude/` branches, acts as the owner, run limits, research preview).
- Anthropic: [Usage and Cost API](https://platform.claude.com/docs/en/manage-claude/usage-cost-api) (Admin key needed) and [Spend Limits API](https://platform.claude.com/docs/en/manage-claude/spend-limits-api) (early access).
- **From memory, not checked today:**
  - Sentry's bundle size for errors only;
  - `filesToDeleteAfterUpload` in `@sentry/vite-plugin`;
  - `posthog-js` offline behaviour and size;
  - UptimeRobot heartbeats being paid only;
  - 2,000 free Actions minutes for private repos on GitHub Free;
  - Console spend notification emails;
  - PowerSync's `/probes/liveness` on self-hosted;
  - Safari's 7-day eviction for sites that aren't installed;
  - whether a REST call counts as Supabase "activity".
- **Where sources disagree:**
  - Supabase's restore window (1 year in the docs, 90 days in a status incident);
  - UptimeRobot's commercial-use terms;
  - Bugsink's free-tier size;
  - whether logged-out visitors can download public-repo artifacts (signed-in users certainly can).
