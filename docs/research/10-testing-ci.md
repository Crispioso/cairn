# 10 · Testing and CI

A new brief, not yet in the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq). Scope agreed in [issue #6](https://github.com/Crispioso/daybook/issues/6).

## The question

**Merging to main deploys straight to production.** main is protected, so every change comes in by PR, and the PR checks are the only gate. How do we make those checks trustworthy, quick and hands-off?

That breaks down into:

1. Which test layers we need, what each one catches, and roughly how many tests and how long.
2. How every PR gets a real backend (Supabase + PowerSync) inside GitHub Actions, and how test users sign in without real email.
3. How to test offline, two users at once, access rules and the service worker in Playwright, and where Playwright falls short.
4. Where seed and test data live, and how they keep up with migrations.
5. How to keep PR checks under about 10 minutes without flaky failures.
6. What staging does after a merge, and what happens when a deploy goes wrong.
7. How Claude Code ends up writing the tests with every change.

Already decided by the owner: merge deploys to production; a staging Supabase + PowerSync pair arrives in M1; iPhone is supported but secondary (WebKit in CI, no real devices); as little manual work as possible; the repo is public, so Actions minutes on standard runners are free.

This builds on [brief 01](01-offline-sync.md) (Supabase + PowerSync, migration pipeline, pgTAP, Squawk, nightly dump), [brief 02](02-app-framework-hosting.md) (Vite SPA, vite-plugin-pwa, Cloudflare Workers, `ci.yml` and `deploy.yml`) and [brief 03](03-sign-in-sharing.md) (email OTP, spaces, RLS plus sync streams, pgTAP access tests).

## What decides it

A few facts shape everything below.

- **There is no human gate after merge.** A bug that passes CI reaches the gym. So the checks must test the real thing (real Postgres, real PowerSync, a real browser with the real service worker), not mocks of it.
- **Three versions are alive at once** (brief 01): the server schema, an old app cached on a phone, and writes that old app queued offline. Tests should cover "old app against new schema", not only "new app against new schema".
- **Access is enforced twice** (brief 03): RLS for the Supabase API, and sync streams for what reaches each phone. PowerSync doesn't use RLS. Each needs its own tests. pgTAP can't see sync streams.
- **The runner is big enough.** A standard `ubuntu-latest` runner on a public repo has 4 CPUs, 16 GB of RAM and 14 GB of SSD. Minutes are free, and the free plan allows 20 jobs at once. Supabase says the full local stack wants 7 GB of RAM. We only need part of it.
- **Playwright's WebKit is not Safari.** On Linux it's a WebKit build for Linux, not Apple's. It's good for "does our code work in WebKit", not for "does iOS behave". Playwright's service worker inspection and routing (`context.serviceWorkers()`, routing worker requests) is Chromium only. Pages in WebKit still register and use service workers; we just can't poke at them from the test.
- **macOS runners can't run Docker.** The free arm64 macOS runners have no virtualisation, so a backend in Docker only works on Linux runners.

## Decision 1: where PR tests get a backend

### Option A: a throwaway stack in every CI job (the proposed direction)

Each e2e job runs `supabase start` (only the services we need), plus self-hosted PowerSync in Docker on the same Docker network. Migrations and seed apply on start. Tests create their own users and data. Everything is thrown away when the job ends.

| | |
|---|---|
| Ease | Medium. One compose file for PowerSync, one script to start and wait, and some config. PowerSync's own Supabase demo does exactly this (`supabase start`, then `docker compose up` on Supabase's network), so there's a working template. |
| Cost | Free. Minutes are unlimited on a public repo. Each job spends about 1 to 2 minutes starting the backend. |
| Solidity | Solid. Each PR tests its own migrations and sync streams, parallel PRs never meet, and no real data is ever involved. The gaps: self-hosted PowerSync (open edition) is not byte-for-byte what PowerSync Cloud runs in production, and local Supabase is not the hosted platform. The post-deploy smoke test (Decision 7) covers those gaps. |

### Option B: run PR tests against the shared staging pair

| | |
|---|---|
| Ease | Easy to start: no Docker in CI. |
| Cost | Free, but it uses the staging pair's capacity. |
| Solidity | Hacky. A PR's migrations aren't on staging until merge, so a PR that changes the schema can't be tested before merge, which is exactly when it matters. Applying PR migrations to staging means two PRs clash, and a closed PR leaves its schema behind. Tests from parallel PRs share data. And staging pauses after a week idle. |

### Option C: mocks only (no backend), plus pgTAP

Playwright runs against the built app with Supabase and PowerSync faked (for example with network mocks), and pgTAP covers the database alone.

| | |
|---|---|
| Ease | Easy and fast. |
| Cost | Free. |
| Solidity | Weak where it counts. Sync, upload, conflict handling and "the partner never receives workouts" are the parts most likely to break, and a mock tests none of them. A green run means little when merge goes live. |

Supabase Branching (a hosted database per PR) is dropped: it needs Pro at $25 a month, and it gives no PowerSync per branch anyway.

### Recommendation: Option A, with three refinements

1. **PowerSync keeps its bucket storage in the same local Postgres**, not MongoDB. PowerSync supports Postgres bucket storage and allows it on the same server as the source from Postgres 14. That means one extra container (PowerSync itself, about 100 MB compressed) instead of three (PowerSync, MongoDB, a replica set init job). Production on PowerSync Cloud doesn't care.
2. **One stack per browser.** The e2e job is a matrix of `chromium` and `webkit`, and each runs its own stack. That's the simplest way to shard, and nothing is shared.
3. **Tests make their own data** ("worlds", see Decision 5) instead of relying on shared seed users, so tests in one run can't trip over each other either.

## Decision 2: the test layers

Rough counts are for the end of M2 (workouts plus shopping list). Times are on a standard public runner, and are estimates until the first workflow runs.

| Layer | Tool | What it catches | Rough count | Run time |
|---|---|---|---|---|
| Static | `tsc`, ESLint, Prettier | Type errors, unused code, unsafe patterns | n/a | 30–60 s |
| Unit | Vitest (Node) | Logic bugs in pure code: the upload handler's per-field last-write-wins, accepting old upload shapes, "latest is shown only when it differs from the goal", version comparison for `min_app_version`, the module registry | 100–200 | under 10 s |
| Component | Vitest browser mode (Chromium) + Testing Library | Screens and design-kit parts: states (empty, loading, offline), focus and keyboard, 48 px tap targets, light and dark themes | 30–60 | 30–60 s |
| Database | pgTAP (`supabase test db`) + Squawk | RLS for every table and every test user, constraints, defaults and triggers, migrations applying from scratch, migrations applying onto last night's production dump, unsafe migration patterns | 100–300 assertions in 10–20 files | 1–2 min including start |
| Sync | Vitest + `@powersync/node` against the CI stack | What each user's device actually receives through the real sync streams; that removing a membership removes rows; that uploads are accepted or rejected as expected | 10–25 | 30–60 s |
| End-to-end | Playwright, Chromium and WebKit | The real app, built, with the real service worker, signing in, writing offline, syncing, two users at once, update flow | 20–40 specs per browser | 2–4 min per browser |
| Compatibility | Playwright, a few specs | The app currently in production (built from main) still works against this PR's schema: expand, then contract is being followed | 3–5 | about 1 min, plus one extra build |

Notes on each:

- **Unit tests** are the cheapest and should hold most of the logic. Keep code that decides things (merging, formatting, ordering) out of React components so it can be tested here.
- **Component tests, three options.** (1) jsdom or happy-dom: fastest, but no real layout, so tap-target sizes and themes can't be checked. (2) **Vitest browser mode** with the Playwright provider (`@vitest/browser-playwright`, 5.1.2 today): a real Chromium, slower to start, but real CSS and real focus. It can even run a real local PowerSync database (not connected), so screens read real SQLite instead of mocks. (3) No component layer, everything in e2e: simplest, but e2e tests are slow and coarse. **Recommendation: (2), kept small**: design-kit parts and the two or three screens with real state, such as the set list. Chromium only; WebKit is covered by e2e.
- **Database tests** are brief 01's and brief 03's checks, unchanged. They need only Postgres, so this job uses `supabase db start` (Postgres alone), which is quicker than the full stack. The rehearsal on the production dump has its own rules (see "Changes to briefs 01–03").
- **Sync tests** are brief 03's "end-to-end sync access test", moved earlier. Since the e2e job runs PowerSync anyway, connecting the Node SDK as each test user costs seconds, not a new piece of infrastructure. They're quicker and more exact than doing the same through a browser. Run them in the e2e job, before Playwright, against the same stack.
- **E2E tests** are few and broad: one happy path per screen, the offline paths, the two-user paths and the update flow. Each spec should earn its keep by testing something no lower layer can.
- **Compatibility tests** are new. The deploy workflow saves each production build (`dist/`) as a cache entry keyed by commit. The PR's e2e job restores main's build and runs a handful of specs with it against the PR's migrated schema: sign in, log a set, see it reach Postgres. This turns brief 01's "expand, then contract" from a rule into a check. Add it once the first non-trivial migration lands; it isn't needed on day one.

## Decision 3: the e2e setup

### Starting Supabase quickly

Only start what the app talks to:

| Container | Keep? | Why |
|---|---|---|
| `postgres` | Yes | Can't be excluded anyway. |
| `gotrue` (Auth) | Yes | Sign-in. |
| `kong` (gateway) | Yes | The app calls Auth and PostgREST through it, and PowerSync fetches the JWKS from `http://kong:8000/auth/v1/.well-known/jwks.json`. |
| `postgrest` | Yes | The upload handler writes through supabase-js (brief 03: uploads use the user's token, so RLS applies). |
| `mailpit` | Yes, small | Only for the one test that exercises the real sign-in email. |
| `realtime` | No | PowerSync replaces it. It's also the service most often reported failing to start in Actions. |
| `studio`, `postgres-meta` | No | UI only. |
| `storage-api`, `imgproxy` | No | No file storage yet. |
| `edge-runtime` | No, until M3 | Turn it on when the judge function exists. |
| `logflare`, `vector`, `supavisor` | No | Logs and pooling, not needed. |

```sh
supabase start -x realtime,studio,postgres-meta,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor
```

**Start-up time.** One project reports about 28 seconds for `supabase start` with images already present. A cold runner also pulls the images first. Expect 60–90 seconds in total with the reduced set (estimate, to be measured). The trick that matters most is **starting the backend in the background while `npm ci` and `vite build` run**, so its start-up overlaps with work we'd do anyway.

**Image caching, three options:**

| Option | Ease | Speed | Solidity |
|---|---|---|---|
| Pull every run | Easiest | Pulls from Supabase's registries are fast on Actions | Solid |
| `docker save` into the Actions cache, `docker load` next time | Medium | Often no faster than pulling for large images (from memory), and it eats the repo's cache space | Fiddly |
| Supabase's native runtime (`supabase start --runtime native`, no Docker) | Easy flag | Supabase reports median start falling from 102 s to 21 s | Experimental: flags and output may change; PowerSync still needs Docker |

**Recommendation:** pull every run, with the reduced service list and the background start. Measure. Only add caching if the backend takes more than about 90 seconds to be ready. Revisit the native runtime when it leaves experimental.

### Running PowerSync next to it

A compose file joins Supabase's Docker network, as PowerSync's demo does:

```yaml
# ci/powersync/docker-compose.yml (sketch)
services:
  powersync:
    image: journeyapps/powersync-service:<pinned stable version>
    command: ["start", "-r", "unified"]
    environment:
      PS_DATA_SOURCE_URI: postgresql://postgres:postgres@supabase_db_daybook:5432/postgres
      PS_STORAGE_URI: postgresql://powersync_storage:…@supabase_db_daybook:5432/postgres
      PS_PORT: "8080"
    volumes: ["./:/config"]          # service.yaml; sync streams come from powersync/
    ports: ["8080:8080"]
    networks: [supabase_network_daybook]
networks:
  supabase_network_daybook:
    external: true                   # created by `supabase start`, named after config.toml's project_id
```

- `service.yaml` uses `storage.type: postgresql`, `client_auth.supabase: true` with `jwks_uri: http://kong:8000/auth/v1/.well-known/jwks.json` and `audience: ["authenticated"]`, and points at the same sync streams file that production uses. One streams file, never a CI copy.
- **Signing keys.** PowerSync's demo generates an ES256 key for local Supabase with `supabase gen signing-key --algorithm ES256`. Do the same in CI on every run, so no key is ever committed, even a test one.
- **Two pieces of SQL.** The `powersync` publication belongs in a normal migration, because production needs it too. The storage user (`powersync_storage`) is CI-only and lives in `ci/powersync/storage.sql`, run after `supabase start`. It must never become a migration.
- **Waiting until ready.** Poll `GET /probes/liveness` on port 8080, then let the first sync test's `waitForFirstSync()` confirm replication is running. Expect 10–20 seconds (estimate).
- **Pin the image** to a stable tag close to what PowerSync Cloud runs, never `latest`. Today's newest tags on Docker Hub are `1.32.x-next` pre-releases, which shows why. Renovate or Dependabot can propose bumps as PRs, which then run the full suite.
- Use `docker compose logs powersync` as a failure artefact. It's the first thing to read when a sync test fails.

### How the app under test connects

- Build once per job with `vite build --mode test`. `.env.test` points at `http://127.0.0.1:54321` (Supabase) and `http://127.0.0.1:8080` (PowerSync).
- Serve it with `vite preview` on `localhost`. Service workers need a secure context, and `localhost` counts, so the real service worker runs.
- **A small test hook,** only in test builds: `window.__daybook = { db, syncStatus, appVersion, vfs }`. It lets tests wait for "uploads done" and read local SQLite without clicking around. Guard it with `import.meta.env.MODE === 'test'` so the production build drops it. A unit test on the production bundle can check the string `__daybook` isn't in it.
- The production bundle is built separately in `deploy.yml`. That difference (env and the hook) is small and deliberate. The post-deploy smoke test covers the real bundle.

### How test users sign in without real email

| Option | Ease | Solidity |
|---|---|---|
| **(a) The real flow through Mailpit.** The test types an email, then reads the code from Mailpit's HTTP API and types it. | Medium. Needs polling and email parsing. | Solid, and it tests our email template. Slow (seconds per sign-in) and adds a moving part to every test. |
| **(b) Admin API, then inject the session.** In Node, with the local service-role key: `auth.admin.generateLink({ type: 'magiclink', email })` returns an OTP without sending anything; `verifyOtp` turns it into a session; the test writes that session into the page's `localStorage` before the app loads. | Easy. About 100 ms per user. | Solid. It's the same session the real flow produces, just without the email. One report says repeated `generateLink` calls for the same user return the same OTP, which doesn't matter with a fresh user per test. |
| **(c) A test-only way in**, such as email and password enabled only in CI, or a "sign in as" endpoint | Easy | Hacky. `config.toml` is pushed to production (brief 03), so a test-only setting risks shipping a back door. |

**Recommendation: (b) for every test, plus one spec using (a)** for the sign-in screen itself (email, code, wrong code, unknown email). Never (c).

Two details:

- **Refresh tokens are single use** (brief 03). Never share one saved session file across parallel tests: two contexts refreshing the same token could end the session. Make a fresh session per test. It's cheap.
- **Auth rate limits.** Local Supabase applies the limits in `config.toml` (`[auth.rate_limit]`). Tests that sign many users in quickly can hit them. Set the CI values through `env()` substitution so production keeps sane limits. (From memory; check the `config.toml` reference.)

### Keeping tests isolated and repeatable

- **The stack is new every run,** so there's no clean-up between runs.
- **Within a run, every test builds its own world**: fresh users with unique emails (`owner+<test-id>@example.test`), their own spaces and memberships, through the service role. Sync streams only send a user their own spaces, so two tests never see each other's rows, even running in parallel.
- **No test depends on another** or on the order they run in.
- **Wait on conditions, never on time.** `expect.poll()` on Postgres for "the row arrived", `expect(locator)` for the UI, and the test hook for "upload queue empty". No `waitForTimeout`.
- **Fixed clock where dates matter** (Playwright's clock API, Vitest's fake timers), so "today's workout" doesn't break at midnight UTC.

## Decision 4: offline, two users, access and the service worker

### Going offline and coming back

```
1. Sign in as a fresh owner; open the workout screen; wait for first sync.
2. context.setOffline(true).
3. Log three sets. Check they show at once, and that the upload queue holds 3.
4. Reload the page (still offline). The shell opens from the service worker; the sets are still there.
5. Check Postgres directly: 0 rows for this user.
6. context.setOffline(false).
7. expect.poll(Postgres count) → 3, within 15 s. Upload queue → 0.
```

This one spec covers brief 02's offline smoke test and goes further.

**The limit to check first:** `setOffline` emulates the network for the browser context. PowerSync syncs from a Web Worker, and the docs don't say whether offline emulation reaches worker connections in both browsers. If it doesn't, the test would pass for the wrong reason (the UI is offline, but the worker still syncs). So the spec must also assert, through the test hook, that PowerSync reports **disconnected** while offline. If that fails in a browser, the fallback is a small proxy (for example Toxiproxy) in front of Supabase and PowerSync that the test switches off. That's solid but one more container, so only add it if `setOffline` proves leaky.

### Two users on the shopping list

Two browser contexts in one test, each signed in as a different user of the same household space:

- **Live sync:** A adds "milk"; B sees it within a few seconds.
- **Offline merge:** both go offline. A ticks "milk", B renames it to "oat milk". Both go online. Both end with "oat milk", ticked: last write wins per field (brief 01).
- **Soft delete beats a stale edit:** A deletes an item offline; B edits it online; A comes back. The item stays deleted.
- **Adding at once never conflicts:** both add five items offline; both end with ten.

### Access checks

Access is tested at three levels, each catching something different:

| Level | Test | Catches |
|---|---|---|
| pgTAP | The partner's role selects from workout tables → 0 rows; inserts → error (brief 03's table) | A missing or wrong RLS policy |
| Sync (Node SDK) | Connect as the partner; after first sync the local workout tables are empty; connect as the owner and they aren't | A sync stream that sends too much (PowerSync ignores RLS) |
| E2E | The partner's app shows no Workouts module; `/workouts` shows "not available"; the test hook finds 0 workout rows in local SQLite | UI gating and the full chain together |

The sync level is the one that matters most, because nothing else checks it. Every module's stream gets a "who must not receive this" test from the module template.

### Service worker and updates

- **Offline shell:** covered by step 4 above, in both browsers.
- **Precache contents** (Chromium): read the service worker's caches and assert the `.wasm` files and PowerSync worker chunks are there. That answers brief 02's open question for good, on every PR.
- **Update flow:** build the app twice with different `APP_VERSION`s into `dist-a` and `dist-b`. A tiny static server serves `dist-a`; the test logs a set, then tells the server to switch to `dist-b`, triggers an update check, and expects the "New version ready · Reload" bar. It must **not** reload by itself. Tap Reload, then check the new version shows in Settings and the set is still there. Swapping the folder on the server (rather than routing the request) is deliberate: Playwright can't route requests for an updated service worker script.
- **`min_app_version`:** set it above the running version in Postgres; expect the blocking screen only after the upload queue is empty.

### Known limits

| Limit | Effect | What we do |
|---|---|---|
| Service worker inspection and routing are Chromium only | Can't read caches or route worker requests in WebKit | Precache checks run in Chromium only; offline-shell checks are behaviour-only, so they run in both |
| Requests for an updated service worker script can't be routed | Can't fake a new version with `page.route` | Two builds and a switchable static server |
| Playwright's Linux WebKit isn't Safari, and OPFS sync access handles may be missing in it (one unconfirmed report) | The app may fall back to the IndexedDB VFS in WebKit tests, while real iPhones use `OPFSCoopSyncVFS` (brief 02) | Assert the VFS is persistent (OPFS or IndexedDB), never in-memory. Log which one. Don't treat WebKit-on-Linux as proof of iOS storage |
| Each Playwright context is a fresh profile | `navigator.storage.persist()` may return false; nothing carries between tests | Tests don't require persistence; reloads within one context keep OPFS and IndexedDB |
| A WebKit bug filed in November 2026 re-fetches the service worker script after every navigation in Playwright's WebKit | Extra requests; could upset update-flow timing | Keep the update-flow test Chromium-first; run it in WebKit too, but quarantine it there if it flakes |
| No Docker on macOS runners | Can't run the backend next to macOS WebKit | Optional nightly job: run the backend-free specs (offline shell, local writes, update flow) in WebKit on `macos-latest` |

## Decision 5: seed and test data

### Options

| Option | Ease | Solidity |
|---|---|---|
| **A: `supabase/seed.sql` only.** Fixed users and spaces, loaded on every reset. | Easy | Fine for local dev and pgTAP. Shared fixed data makes parallel e2e tests collide. |
| **B: factories only.** TypeScript functions that make users, spaces and module rows through the service role. | Medium | Isolated and flexible. Local dev starts empty, which is annoying. |
| **C: both, each for its own job** | Medium | Solid. Recommended. |

### Recommendation: Option C

- **`supabase/seed.sql`**: a small, readable dev world. Owner, partner, friend and stranger; the three spaces from brief 03; a few workouts and shopping items. Used by `supabase db reset` locally and as the baseline for pgTAP. Fake emails only (`@example.test`). No real data ever goes in git.
- **pgTAP fixture** (`supabase/tests/database/00-fixture.sql` or helpers): makes the four test users inside each test's transaction, so access tests don't depend on seed rows changing.
- **Factories** (`tests/factories/`): `createWorld({ modules: ['shopping'], members: ['owner', 'partner'] })` returns users with sessions, spaces and ids. Used by sync tests and e2e. Typed from `supabase gen types`, so a renamed column breaks the build, not a test at run time.

### Keeping them in step with migrations

- **The seed runs on every CI start.** A migration that breaks `seed.sql` fails the database job straight away.
- **Generated types are checked.** CI runs `supabase gen types typescript --local` and fails if the committed file differs. Factories and app code use those types, so drift shows up as a type error.
- **The module template** includes a seed block and a factory for the new module's tables, so new modules start in step.
- **Expand, then contract applies to seed data too.** The contract PR that drops a column also removes it from `seed.sql` and the factories. The type check makes sure of it.

## Decision 6: speed and flakiness

### The time budget

Jobs run in parallel, so the PR's wall-clock time is the slowest job.

| Job | Steps | Estimate |
|---|---|---|
| `static` | install (cached), typecheck, lint, unit, component | 2–3 min |
| `database` | `supabase db start`, migrations from scratch, seed, pgTAP, Squawk, `powersync validate`, type check, dump rehearsal | 2–4 min |
| `e2e (chromium)` | install; start backend in background; build; PowerSync up; sync tests; Playwright | 5–8 min |
| `e2e (webkit)` | same, WebKit only, no sync tests | 5–8 min |
| `preview` | build with staging config, upload a Cloudflare preview, comment the URL | 1–2 min |
| `ci-ok` | needs all the above; the only required check | seconds |

That's about **6–8 minutes** for a typical PR, inside the 10-minute target with some room. Cache the npm store and Playwright browsers (keyed by lockfile and Playwright version). Install only the browser the job needs (`playwright install --with-deps chromium`).

### Retries

| Option | Ease | Solidity |
|---|---|---|
| No retries | Easy | Honest, but one network hiccup blocks a merge |
| Retries, flaky results ignored | Easy | Hides real races. A flaky sync test can be a real bug: offline merge is exactly where races live |
| **One retry, flaky reported, nightly hunt** | Medium | Solid |

**Recommendation:** `retries: 1` in CI with `retryStrategy: 'isolated'` (retries run at the end, one at a time, so they don't fight the rest of the suite). A test that passes on retry passes the PR but is marked flaky in the report. A **nightly job** runs the e2e suite with `--repeat-each=5` in both browsers with `failOnFlakyTests`, and opens or updates a GitHub issue listing flaky tests. Claude Code fixes those like any bug. A test that stays flaky for a week gets a `test.fixme` and an issue, never a longer timeout.

### Sharding

The browser matrix is already a 2-way shard. Playwright's `--shard` with blob reports and `merge-reports` is the next step if one browser's job passes about 8 minutes. That's unlikely before M3. Within a job, use 2–3 workers; each test has its own world, so they don't clash.

### Running only what a change touches

| Option | Ease | Solidity |
|---|---|---|
| Run everything on every PR | Easiest | Solid. At 6–8 minutes and zero cost, there's little to save |
| Path filters per job (for example `dorny/paths-filter`) plus `ci-ok` | Medium | Fine, but the filter rules become another thing that can be wrong. "This change can't affect sync" is the kind of guess that goes live untested |
| Playwright `--only-changed` | Easy | Hacky as a gate: it follows imports from changed test files, but a migration or a sync stream change touches no import |

**Recommendation: run everything**, except skip the heavy jobs when a PR only touches `docs/**` or Markdown. Do that with an `if:` on each job, not workflow-level path filters. GitHub leaves a required check "pending" forever when a whole workflow is skipped by path filters, but counts a job skipped by `if:` as passed. With one required check (`ci-ok`, using `needs` and `always()`), branch protection never needs editing when jobs change.

## Decision 7: staging's role and the post-deploy smoke test

Staging is a second free Supabase project and PowerSync instance (owner decision, M1). It does two jobs:

1. **The backend for preview deploys.** PR previews build with the staging config. Staging only ever gets migrations from main. PRs never migrate it, so parallel PRs can't clash. A PR that changes the schema gets a note in its preview comment: "this PR changes the schema; the preview may break on the new parts until merge". CI's throwaway stack is the real test for those PRs.
2. **A rehearsal of every deploy, with a smoke test**, before production.

### What runs on merge

```
merge to main
  └─ deploy.yml (concurrency: one at a time)
     1. staging-db     supabase db push, deploy sync streams, functions → staging
     2. staging-app    wrangler deploy (staging Worker)
     3. staging-smoke  Playwright smoke against the staging URL
     4. prod-db        same as 1 → production          (needs: staging-smoke)
     5. prod-app       wrangler deploy → production
     6. prod-smoke     Playwright smoke against production
        └─ on failure: wrangler rollback → previous app version; open an issue; alert (brief 11)
```

There's still no human step after merge. Staging is an automatic gate inside the deploy: if staging fails, production is never touched.

### What the smoke test does

| Option | Ease | Solidity |
|---|---|---|
| None | Easy | We'd learn about a broken deploy at the gym |
| HTTP checks only: `index.html`, `sw.js`, a wasm file and the manifest return 200 with the right headers; Supabase and PowerSync health endpoints answer | Easy | Catches a broken upload or an outage, not broken sign-in or sync |
| **A signed-in smoke user** | Medium | Solid. Recommended |

The recommended smoke test, about 30 seconds per environment:

- A dedicated `smoke@…` user exists in staging and production, with its own personal space and nothing else. It shares no space with anyone, so it can't see real data, and nobody sees its data.
- It signs in the same way as the e2e tests: a small step uses the service-role key (a GitHub secret) to make a session, so no email is sent.
- It opens the deployed app, checks the version shown matches the commit, logs one set, and waits for the row to appear in Postgres. On staging it also goes offline and back.
- It cleans up its rows afterwards (production data stays tidy; deletes are soft, so a nightly clean-up can remove them for real).

### When it fails

- **Staging smoke fails:** the deploy stops. Production is untouched. Open an issue with the trace. The next PR fixes it (or reverts).
- **Production smoke fails:** run `wrangler rollback` to the previous app version automatically, then open an issue and alert. Phones just see another update. The **database is never rolled back automatically**: expand, then contract means the previous app still works with the new schema, which is what the compatibility tests check. A bad migration is fixed forward by a new PR.
- **Alerting** belongs to brief 11 (monitoring). From here it only needs "open a GitHub issue and send a notification".

### A nightly smoke too

Run the smoke test on a schedule against staging and production every night. It catches outages between deploys, and a signed-in sync every night may keep both free Supabase projects and PowerSync instances from pausing (brief 01's open question). Brief 11 should decide whether this lives in its monitoring or here.

## The CI pipeline at a glance

| When | Workflow | Jobs | Gate |
|---|---|---|---|
| Every PR (and every push to it) | `ci.yml` | `static` · `database` · `e2e (chromium)` · `e2e (webkit)` · `preview` → `ci-ok` | `ci-ok` is the only required check on main |
| Docs-only PR | `ci.yml` | `static` (lint Markdown only), heavy jobs skipped by `if:` → `ci-ok` | Same |
| Merge to main | `deploy.yml` | staging db → staging app → staging smoke → prod db → prod app → prod smoke | Staging smoke gates production; prod smoke failing rolls the app back |
| Nightly | `nightly.yml` | flaky hunt (`--repeat-each=5`), smoke on staging and production, optional macOS WebKit run | Opens or updates issues |
| Nightly | `backup.yml` | Brief 01's production dump, encrypted (see below) | n/a |
| Weekly | Dependabot or Renovate | Version bumps (Playwright, Supabase CLI, PowerSync image) as PRs | They go through `ci.yml` like any PR |

Fork PRs get no secrets, so `preview` and the dump rehearsal skip themselves there (brief 02). Everything else runs, because the throwaway stack needs no secrets. That's a nice side effect of Option A.

## Decision 8: who writes and maintains tests

Claude Code writes the tests along with the code. The point of the conventions is that a PR with no tests looks wrong to both Claude and the owner.

### A rule in CLAUDE.md

Proposed text for a "Testing" section (not added by this brief):

- Every change comes with tests at the lowest layer that can catch its bugs. Logic → unit. A screen → component or e2e. A migration or policy → pgTAP. A sync stream → a sync test that includes who must **not** receive the rows.
- Every bug fix starts with a failing test that reproduces it.
- Every new module copies the module template's tests: pgTAP access file, sync stream test, factory, one e2e happy path and one offline path.
- Never weaken a test to make it pass (no longer timeouts, no `skip`) without an issue that says why.
- Run `npm run check` (static, unit, component, `supabase test db`) before opening a PR. CI runs the rest.
- Migrations follow expand, then contract. If a PR drops or renames anything, say which earlier PR expanded it.

### A PR template

```markdown
## What and why

## Tests
- [ ] Unit / component tests for new logic and screens
- [ ] pgTAP for new tables, policies or migrations
- [ ] Sync test for new or changed streams (including who must not receive rows)
- [ ] E2E for new user-facing flows, including offline
- [ ] None needed, because: …

## Database
- [ ] No migration
- [ ] Expand only
- [ ] Contract (expanded in #…; heartbeat shows no older clients)
```

### Checks that enforce it

- **Every table has RLS on** (pgTAP, brief 03).
- **Every table in the sync streams has a sync test** that mentions it. A small script compares table names in the streams file with those in `tests/sync/`. Cheap and blunt, and it catches the most dangerous gap.
- **Every module folder has the template's test files.** Another small script.

### Coverage, without gold-plating

- **No overall coverage percentage gate.** It rewards testing trivial code and punishes good e2e tests that don't count.
- **A floor on `src/core/db/`** (the upload handler and conflict logic): 90% of lines and branches in unit tests. That's the code that can silently lose a gym write.
- **Coverage of the risky things, by rule instead of by number:** every table has access tests, every stream has a "must not receive" test, every module has an offline e2e path.
- Show the Vitest coverage report in the job summary for information.

## Recommendation

- **A throwaway backend in every e2e job:** `supabase start` with only Postgres, Auth, Kong, PostgREST and Mailpit, plus pinned self-hosted PowerSync storing its buckets in the same Postgres. Start it in the background while the app builds. Never test PRs against staging.
- **Seven layers, mostly cheap ones:** static, unit (Vitest), component (Vitest browser mode, small), database (pgTAP, Squawk, dump rehearsal), sync (Node SDK as each user), e2e (Playwright in Chromium and WebKit), and later a compatibility check that runs the production build against the PR's schema.
- **Test users sign in through the admin API** (`generateLink` then `verifyOtp`, session injected), with a fresh world per test. One spec covers the real email-code flow through Mailpit.
- **Offline, two-user, access and update-flow specs** as described, with the PowerSync connection state asserted so `setOffline` can't pass for the wrong reason.
- **About 6–8 minutes per PR,** run everything except on docs-only PRs, one retry with flaky tests reported, and a nightly flaky hunt.
- **On merge:** staging deploy and smoke test, then production deploy and smoke test, with automatic `wrangler rollback` and an issue if production fails. No automatic database rollback.
- **Conventions:** a CLAUDE.md testing rule, a PR template, test files in the module template, and small scripts that fail CI when a table or module has no tests.

## Changes to briefs 01–03

**Brief 01**

- **The production dump must not be an Actions artifact.** Artifacts on a public repo can be downloaded by anyone with read access, which is everyone. Store the nightly dump encrypted (for example with `age`, key in a GitHub secret) in a private repo or a private Cloudflare R2 bucket. The rehearsal step decrypts it inside the job, never prints rows, and only runs on PRs from our own branches.
- **Staging arrives in M1, not before M2** (owner decision), and the deploy order becomes staging, smoke test, then production, with no manual approval. Brief 01's "production after a manual approval" is replaced by the automatic staging gate.
- The "Check the PR" step grows from four checks to the full `database` job above, and migrations are also exercised by the e2e jobs, since `supabase start` applies them.
- The nightly smoke test may answer the pausing question.

**Brief 02**

- **`ci.yml` grows** from an offline smoke test against `vite preview` to the job list above: a browser matrix with a full backend, `ci-ok` as the single required check, and a `nightly.yml`.
- **`deploy.yml` gains** the staging steps, the two smoke tests, automatic rollback on a failed production smoke, and saving `dist/` by commit for compatibility tests.
- **Previews point at staging**, which settles brief 02's "previews need a backend" conflict. PRs never migrate staging.
- A `test` build mode with a small `window.__daybook` hook, stripped from production builds.
- The precache check for `.wasm` files becomes an automated Chromium test, which closes brief 02's open question once it passes.
- Playwright's service worker inspection is Chromium only, and Linux WebKit isn't proof of iPhone storage behaviour. Brief 02's `OPFSCoopSyncVFS` advice for Safari stays untested in CI.

**Brief 03**

- **The end-to-end sync access test moves from "before M2" to M1.** The CI stack already runs PowerSync, so it's cheap from day one, and workouts are the first private data at stake.
- **The local email catcher is Mailpit**, not Inbucket, in current Supabase CLI versions.
- Tests sign in with `generateLink` and `verifyOtp` through the admin API, never a test-only sign-in method in `config.toml`.
- Auth rate limits in `config.toml` need `env()` values so CI can raise them without changing production.
- Kong must stay running in CI, because PowerSync reads the JWKS through it.
- A dedicated smoke user, with its own empty personal space, is needed in staging and production. The invite script (brief 03) can create it.

## Open questions

- **Does `context.setOffline` cut PowerSync's Web Worker connection** in both Chromium and WebKit? If not, add a switchable proxy. The first offline spec will answer this.
- **Does PowerSync's Postgres bucket storage behave the same as Cloud's** for our tests? Which open-edition version is closest to what PowerSync Cloud runs? Ask PowerSync or watch their changelog.
- **Real start-up times** for the reduced Supabase stack and PowerSync on a cold runner. If they pass about 90 seconds, try image caching or Supabase's native runtime.
- **Is the WebKit job worth its minutes** if Linux WebKit mostly falls back to the IndexedDB VFS? Probably yes for UI and logic, but it says little about iPhones. A nightly macOS WebKit run of the backend-free specs is the cheap extra.
- **Should the smoke user's writes in production be cleaned up** by a hard delete (needs the service role) or left soft-deleted? Hard delete nightly is tidier.
- **Brief 11 overlap:** who owns the nightly smoke and the alert channel? This brief assumes "open an issue, and brief 11 sends the notification".
- **Compatibility tests across more than one version:** testing only main's build against the PR covers the last version. Phones can be several versions behind. The `client_heartbeat` data (brief 02) could pick which old builds to test, but that's for later.

## Build notes

Pieces of work in order. **★ = must exist before M1's first feature PR.**

1. ★ **Tooling and the `static` job:** TypeScript, ESLint, Prettier, Vitest (unit), `npm run check`, and `ci.yml` with `static` and `ci-ok`. Make `ci-ok` the required check on main (**the owner sets branch protection once**).
2. ★ **The `database` job:** `supabase db start`, migrations from scratch, seed, pgTAP with the RLS-everywhere test, Squawk, `powersync validate`, and the generated-types check.
3. ★ **The CI backend script:** reduced `supabase start` in the background, signing key generation, `ci/powersync/` compose file, `service.yaml` and storage SQL, waiting on the liveness probe, logs as artefacts on failure. Pin versions.
4. ★ **Factories and auth helpers:** `createWorld()`, sessions through `generateLink` and `verifyOtp`, session injection for Playwright, `env()` rate limits in `config.toml`.
5. ★ **Sync tests:** `@powersync/node` connecting as each user; the first "partner must not receive" test, even before the shopping list exists (use the access tables from brief 03).
6. ★ **Playwright and the e2e matrix:** config with Chromium and WebKit projects, `vite build --mode test`, the test hook, the offline spec, the sign-in spec through Mailpit, and the precache check. `retries: 1`, `retryStrategy: 'isolated'`, traces on failure.
7. ★ **CLAUDE.md testing rule and the PR template.** (A separate PR; this brief doesn't edit CLAUDE.md.)
8. ★ **Module template tests:** pgTAP access file, sync test, factory, e2e happy path and offline path. Workouts copies them first.
9. **Staging pair and `deploy.yml` with the smoke tests:** staging Supabase and PowerSync (**the owner creates the projects and secrets once**), smoke user in both environments, staging then production, automatic `wrangler rollback`, issue on failure. Needed before the first merge that deploys real features, so in practice alongside the first M1 feature.
10. **Previews on staging** with the schema-change note in the PR comment.
11. **Component tests** in Vitest browser mode, once the design kit (brief 04) has its first parts.
12. **Update-flow spec** (two builds, switchable server) and the `min_app_version` spec. Before the first release that someone has installed.
13. **`nightly.yml`:** flaky hunt, nightly smoke, optional macOS WebKit run.
14. **Encrypted dump storage** and the rehearsal step in the `database` job (changes brief 01's backup).
15. **Compatibility tests** (main's build against the PR's schema), from the first non-trivial migration.
16. **M2:** the two-user shopping specs and the shopping access tests at all three levels.
17. **M3:** turn on `edge-runtime` in CI; judge function tests with the Claude provider faked behind its interface (never a real API call in CI).

## Sources (checked 21 December 2026)

- GitHub: [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) (4 CPUs, 16 GB RAM, 14 GB SSD for public repos; `ubuntu-latest` is 24.04); [Actions limits](https://docs.github.com/en/actions/reference/limits) (20 concurrent jobs on Free, 6 hours per job); [billing](https://docs.github.com/en/actions/reference/usage-limits-billing-and-administration) (standard runners free on public repos); [troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) (path-filtered workflows stay pending, `if:`-skipped jobs pass); [downloading workflow artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) (anyone with read access); [runner-images issue on Docker on arm64 macOS](https://github.com/actions/runner-images/issues/9254).
- Playwright: [release notes](https://playwright.dev/docs/release-notes) (1.66 with Chromium 160, WebKit 27.2, Firefox 162; `retryStrategy: 'isolated'` in 1.62; conditional retries and `'deferred'` in 1.66; test locks in 1.63; service worker request routing in Chromium only since 1.57); [service workers](https://playwright.dev/docs/service-workers) (Chromium only; updated service worker scripts can't be routed, issue #14711); [`failOnFlakyTests`](https://playwright.dev/docs/api/class-testconfig). `@playwright/test` 1.66.1, `vitest` 5.1.2, `@vitest/browser-playwright` 5.1.2, `@powersync/node` 1.4.1, `supabase` 3.7.0 from `npm view`.
- WebKit: [bug 332455](https://bugs.webkit.org/show_bug.cgi?id=332455) (service worker script re-fetched on every navigation in Playwright's WebKit). The note that Playwright's Linux WebKit may deny OPFS `createSyncAccessHandle()` comes from a [third-party package's notes](https://unpkg.com/@pgxsinkit/pgwasm@0.5.2/skills/opfs/SKILL.md), read only as a search snippet. Unconfirmed.
- Supabase: [`supabase start`](https://supabase.com/docs/reference/cli/supabase-start) (`-x` container names, Mailpit, 7 GB for everything); [CI testing guide](https://supabase.com/docs/guides/deployment/ci/testing) (`setup-cli`, `db start`, `test db`); [Docker and native runtimes](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes) (experimental); [blog: a local Supabase project per agent](https://supabase.com/blog/local-supabase-project-per-agent-with-or-without-docker) (102 s to 21 s, from a search summary); [CLI issue #1737](https://github.com/supabase/cli/issues/1737) (realtime failing in Actions); [`generateLink`](https://supabase.com/docs/reference/javascript/auth-admin-generatelink); [pgflow PR #423](https://github.com/pgflow-dev/pgflow/pull/423) (about 28 s start with cached images, pre-starting saves about a minute).
- PowerSync: [self-hosted local development](https://docs.powersync.com/self-hosting/local-development) (image, `start -r unified`, ports); [Supabase local development](https://docs.powersync.com/integrations/supabase/local-development) (self-hosting recommended locally; the page timed out, summary from search); [self-hosted instance config](https://docs.powersync.com/configuration/powersync-service/self-hosted-instances.md) (Postgres bucket storage on the same server from Postgres 14, `!env PS_*`); [health checks](https://docs.powersync.com/maintenance-ops/self-hosting/healthchecks) (`/probes/startup`, `/probes/liveness`); [self-host demo for Supabase](https://github.com/powersync-ja/self-host-demo/tree/main/demos/supabase) (`service.yaml`, `docker-compose.yaml` and `setup.sh` read from the repo: Supabase network, JWKS through Kong, ES256 signing key); [Docker Hub tags](https://hub.docker.com/r/journeyapps/powersync-service) (newest are `1.32.x-next`, about 104 MB).
- **From memory, not checked today:** that `docker save` caching is often no faster than pulling; that `setOffline` may not reach Web Worker connections; `supabase_db_<project_id>` as the Postgres container name; `[auth.rate_limit]` and `env()` in `config.toml`; Mailpit's HTTP API; `generateLink` returning the OTP in `properties.email_otp`; Toxiproxy as a switchable proxy; Vitest browser mode being stable; the Actions cache size limit.
