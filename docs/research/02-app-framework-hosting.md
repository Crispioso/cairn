# 02 · App framework and hosting

Brief 02 from the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq).

> **Decisions after review (21 December 2026)**
>
> - **A domain will be bought** for sign-in email and a stable app address (issue #3).
> - **Staging comes in during M1**, not M2. It's the backend for preview deploys and gets a smoke test after each deploy.
> - **Merging to main deploys straight to production.** main is protected, and the automated PR tests ([brief 10](10-testing-ci.md)) are the gate. On merge: staging first, then production, with an automatic app rollback if the production smoke test fails.
> - **iPhone is supported but secondary:** Safari's storage engine, an "Add to Home Screen" help screen, and WebKit in the tests. No real-device testing until someone uses one.

## The question

Which web framework do we build on, how does the app install on Android, and where is it hosted for free or close to it?

Four decisions follow from that:

1. **Framework:** what the app is written in, and whether it renders on a server at all.
2. **PWA:** how the service worker, manifest and updates work, so the app opens at the gym with no signal and updates safely.
3. **Hosting:** where the built files live, with preview deploys per pull request.
4. **CI/CD:** how app deploys sit next to the migration pipeline from brief 01.

Shared constraints: offline first, a handful of users, invite only, running cost near zero, one builder who sometimes wants to learn, and one installable PWA with modules on a shared core.

Brief 01 has already chosen **Supabase + PowerSync**, with the PowerSync web SDK running SQLite (wa-sqlite) in the browser, in a Web Worker, with wasm files. Everything here has to fit that.

## What decides it

A few facts settle most of this before we compare anything.

- **The data lives on the phone.** Every screen reads from local SQLite through PowerSync. A server has no copy of "my workouts" to render. PowerSync's own docs say that when it runs on a server (`ssrMode`), queries return empty results and sync is off.
- **The app must open with no signal.** Whatever we build, the first screen at the gym comes from the service worker's cache, not from a server. So the offline app is a cached static shell plus JavaScript, whatever framework produced it.
- **Nothing is public.** It's invite only, so SEO, link previews and first-visit speed for strangers don't matter.
- **Server-side code is small and already has a home.** The MTG judge (M3), web push sending (M4) and the MCP server (M4) need a server. Supabase Edge Functions can host all three: 500,000 invocations a month free, with the Supabase JWT checked for us. They deploy with the same `supabase` CLI that brief 01's pipeline already runs.

So server rendering (SSR) buys us nothing. It costs a server runtime, hydration bugs, and a code path where PowerSync isn't running. **The real question is which tool builds the best SPA**, and whether we want a framework's server features later.

### What rogy-tracker taught us

rogy-tracker used TanStack Start with SSR. Looking at it again:

- **The root route fetched the user through a server function** (`fetchUser` in `beforeLoad`). Every cold start needed the network before anything rendered, so it couldn't have worked offline even with a service worker.
- **The service worker was written by hand and then switched off.** All the caching code in `public/sw.js` is commented out. When it was on, it was cache-first for everything, including the HTML, with a hand-bumped `CACHE_NAME` and no way to tell the user a new version was ready. That's the classic recipe for phones stuck on an old version.
- **The stylesheet came from a CDN** (unpkg). A cross-origin file like that is easy to miss when precaching, and then offline pages render unstyled.
- **The manifest was fine.** It had name, icons, maskable icons, standalone display and `lang: en-GB`. We can reuse that shape.

None of this is TanStack Start's fault. But it shows that SSR plus a hand-written service worker pulls against offline first, and that the update flow needs a tool, not hand-made code.

## Decision 1: Framework

### Option A: Vite + React SPA with TanStack Router

A plain Vite app. TanStack Router gives type-safe, file-based routes through its Vite plugin. No server code at all. The build is a folder of static files.

| | |
|---|---|
| Ease | Easy. It's the same router the owner used in rogy-tracker, without the server half. PowerSync's own React demos are plain Vite apps, so their `vite.config` is a working template: `optimizeDeps.exclude: ['@powersync/web']` and `worker.format: 'es'`. That's all the wasm and worker setup it needs. |
| Cost | Free. Static files only, so any static host works, and serving them costs nothing on Cloudflare (see Decision 3). |
| Solidity | Solid. Vite 8 is stable (since March 2026). PowerSync's demos run on Vite 8. vite-plugin-pwa 2.0 supports Vite 8. `@powersync/react` gives hooks, and there's an official TanStack Query integration (`@powersync/tanstack-react-query`). There's a TanStack DB collection too (`@tanstack/powersync-db-collection`, still a release candidate). Fewest moving parts of the three. |
| Fit | Very good. It's the shape the offline app ends up as anyway. Route-based code splitting gives each module its own chunk. **There's a way back:** Start uses the same router and route files, so moving to Start later is mostly config, not a rewrite. |

### Option B: TanStack Start in SPA mode

The framework rogy-tracker used. With `spa: { enabled: true }` it prerenders one shell page (`/_shell.html`) at build time, and the rest runs in the browser. Server functions and server routes are still available, but they need a server runtime.

| | |
|---|---|
| Ease | Medium. It's familiar, but we'd be switching most of it off. PowerSync has to be kept off the server: either `defaultSsr: false` or a client-only boundary around the provider. TanStack's own guidance for TanStack DB says the same. Root loaders run at build time, so auth checks must not live there (rogy-tracker's mistake). |
| Cost | Free if we only serve the shell. Using server functions means running a Worker, which counts against the free 100,000 requests a day on Cloudflare. That's a lot for us, but it's a limit Option A doesn't have. |
| Solidity | Good, but more surface. Start is still at 1.x and moves fast. Each release touches both the build and the server side, and SPA mode is the less-trodden path. More things can break that we don't use. |
| Fit | Its main extra is server functions as a place for the judge's API key. Supabase Edge Functions already do that, next to the data and inside the same pipeline. Keeping secrets in two places (Edge Functions and a Worker) is worse than one. |

### Option C: React Router v8 framework mode, with `ssr: false`

React Router v8 came out in June 2026. Its framework mode (formerly Remix) has a mature SPA mode: `ssr: false` builds an `index.html` and the app runs client-side.

| | |
|---|---|
| Ease | Medium. It's well documented, but it's new to the owner and has its own conventions: route modules, `clientLoader`, and a build-time render of the root route, so routes must be safe to import on a server. |
| Cost | Free. Static output. |
| Solidity | Very solid. It has the longest record of the three and a large user base. |
| Fit | Fine, but no better than A for our needs, and less type-safe than TanStack Router. Its loader and action model is designed around a server, and our data comes from local SQLite hooks instead. It fits the "learn something" goal, but in an area that doesn't help daily use. |

### Considered and dropped

- **SvelteKit 3 with adapter-static** (stable since October 2026). It's a good SPA builder with smaller bundles and has its own service worker support. But PowerSync ships official React and Vue packages and no Svelte one, so we'd write our own live-query glue. And it moves us away from the React headless libraries (React Aria, Radix, Base UI) that brief 04 is likely to want. It's a good thing to learn on a side project, not on this one.
- **Next.js.** It's built around server rendering and Vercel. Everything it's good at is something we've just decided we don't need.

### Recommendation

**Option A: Vite + React + TanStack Router, as a pure SPA.** It's the simplest thing that is fully offline, it matches PowerSync's reference setup exactly, and the owner already knows the router. Keep server code in Supabase Edge Functions. If a real need for framework server functions shows up later, moving to TanStack Start is a small step because the routes carry over.

## Decision 2: PWA and installing on Android

### Option A: Hand-written service worker

We write `sw.js` ourselves: precache list, fetch handler, cache clean-up, update messages.

- **Easy or hard:** hard to get right. The precache list has to include every hashed file Vite emits, including the PowerSync worker chunks and the `.wasm` files. Those names change every build, so a hand-kept list goes stale.
- **Solid or hacky:** hacky in practice. rogy-tracker is the evidence: it was switched off before it ever worked offline.
- **Good for:** learning how service workers work. Not for an app we rely on at the gym.

### Option B: vite-plugin-pwa (Workbox), `generateSW`

The plugin reads Vite's build output and generates the whole service worker, with a precache manifest of every hashed file. It also generates the manifest and gives a `useRegisterSW` React hook for the update prompt.

- **Easy or hard:** easiest. PowerSync's own `react-supabase-todolist` demo uses exactly this.
- **Solid or hacky:** solid. Workbox is mature, and precaching from the build output means nothing gets missed.
- **Limit:** we can't add our own code to the service worker, such as a `push` handler.

### Option C: vite-plugin-pwa, `injectManifest`

Same plugin, but we write a small `src/sw.ts` and the plugin injects the precache list into it. We call Workbox's `precacheAndRoute()` and `NavigationRoute`, and we can add our own handlers next to them.

- **Easy or hard:** easy. It's about 30 lines more than Option B.
- **Solid or hacky:** solid. Workbox still does the hard part.
- **Fit:** M4 needs web push reminders, and push needs `push` and `notificationclick` handlers in our service worker. Starting with `injectManifest` means we won't switch strategy and service worker shape on phones that are already installed.

### Recommendation: Option C, set up like this

**App shell and precaching**

- Precache everything the build emits: `globPatterns: ['**/*.{js,css,html,wasm,svg,png,woff2}']`. Add `wasm` explicitly, because the default only covers JS, CSS and HTML. Raise `maximumFileSizeToCacheInBytes` to about 5 MB, because the SQLite wasm builds are over Workbox's 2 MiB default. PowerSync's demo does the same. The spike should check that the `.wasm` files and worker chunks really appear in the precache manifest.
- Use a `NavigationRoute` to `index.html` for every in-app URL, so deep links like `/workouts/push` open offline.
- Don't cache Supabase or PowerSync traffic in the service worker. PowerSync handles its own offline state in SQLite. Caching its requests would only cause confusion.
- Self-host fonts and CSS. Nothing cross-origin should be in the app shell (lesson from rogy-tracker).

**Update flow**

- Use `registerType: 'prompt'`, not `autoUpdate`. When a new version is waiting, show a calm "New version ready · Reload" bar. Never reload on its own in the middle of a workout. Data is safe in SQLite either way, but losing your place on screen is annoying.
- Check for updates when the app comes back to the foreground (`registration.update()` on `visibilitychange`) as well as on load. Installed PWAs can stay open for days.
- Cache headers keep this honest: `index.html`, `sw.js` and the manifest must never be cached long by the CDN, and hashed files under `/assets/` are cached for a year as immutable (see Decision 3).

**How updates tie to expand, then contract (brief 01)**

The service worker is *why* brief 01 needs expand, then contract. An old app version can stay cached on a phone for days. The rules that keep this safe:

1. **The database goes first.** On merge, the pipeline applies migrations and sync rules *before* it deploys the app (see Decision 4). A new app version never reaches a phone before the schema it needs.
2. **Old versions keep working.** Expand-only changes mean the old cached app still syncs. The upload handler accepts old shapes, as brief 01 says.
3. **Build a version into the app.** Vite `define`s an `APP_VERSION` (the git SHA or a date). The app shows it in Settings.
4. **Know which versions are still out there.** This is new and worth adding. Each device writes a small `client_heartbeat` row (user, device id, app version, last seen) through PowerSync when it syncs. Brief 01 says "old clients can't be seen". This makes them visible, at least once they've synced. A contract PR can then check "every device seen in the last 30 days is on version X or later" instead of just waiting a fortnight.
5. **An escape hatch.** A synced `min_app_version` setting. If the running app is older, it shows a blocking "Please update" screen *after* its upload queue has been flushed. We'd rarely use it, but it costs little and turns a stuck old phone into a one-tap fix.

**Manifest and icons**

- Generate the manifest from the plugin config with `id`, `name`, `short_name`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `lang: 'en-GB'`, `background_color` and `theme_color`.
- The manifest only takes one `theme_color`. For dark mode, add `<meta name="theme-color" media="(prefers-color-scheme: dark)">` in `index.html` as well.
- Make icons from one SVG with `@vite-pwa/assets-generator`: 192 and 512 px, plus maskable versions. Chrome needs 192 and 512 to offer install.
- Add `shortcuts` for "Start workout" and "Shopping list". A long press on the icon then jumps straight to that screen, which fits "every need gets its own screen".
- Add `description` and a couple of `screenshots`. Chrome on Android shows a richer install sheet when they're there.

**Install prompt**

- Chrome's criteria are HTTPS, a manifest with the fields above, and some user engagement. web.dev's current page doesn't list a service worker. An older Chrome post says the prompt still wants a fetch handler. Our service worker has one anyway, so it doesn't matter which is right.
- On Android with Google services, Chrome installs a **WebAPK**: a real app icon in the launcher and app drawer, with its own entry in settings.
- Catch `beforeinstallprompt` and show our own "Install Daybook" button in Settings, not a pop-up. With a handful of users, a one-line "open in Chrome, then tap Install" message in the invite also works.

**Keeping data on the device**

- Call `navigator.storage.persist()` after sign-in, as brief 01 says. Chrome doesn't ask the user. It grants persistence based on signals, and "added to home screen" is one of them, so an installed PWA should get it. Show the result in Settings ("Storage: protected" or not) so we notice if it's refused.
- **Choose the PowerSync VFS on purpose.** PowerSync's `vfs: 'auto'` picks `SimpleOpfsVFS` (OPFS) when it can. When OPFS isn't available, for example in some private browsing modes, **it quietly falls back to an in-memory database that keeps nothing.** For an app that must never lose a gym write, that's the wrong failure. Set `SimpleOpfsVFS` explicitly, fall back to `IDBBatchAtomicVFS` (IndexedDB) if OPFS is missing, and never use in-memory. If anyone uses an iPhone, PowerSync currently advises `OPFSCoopSyncVFS` because of a Safari bug.
- **No COOP/COEP headers are needed.** PowerSync's docs list cross-origin isolation only for one experimental in-memory option. Every persistent VFS works without it, and a PowerSync maintainer confirms the wa-sqlite VFSs don't use `SharedArrayBuffer`. Leaving those headers off is better: COEP would block any cross-origin image or font that doesn't send CORP headers.

## Decision 3: Hosting

The app is static files: HTML, JS, CSS, wasm and icons. Any static host will do. What separates them is free-tier limits, preview deploys per pull request, custom headers and custom domains.

### Option A: Cloudflare Workers (static assets only)

Cloudflare now points new projects at Workers with static assets rather than Pages. Pages still works but gets fewer new features. With no Worker script, it's just a CDN serving our `dist/` folder.

| | |
|---|---|
| Ease | Easy. A ten-line `wrangler.jsonc` with `assets.directory: './dist'` and `not_found_handling: 'single-page-application'`, and headers go in a `public/_headers` file. `wrangler deploy` from CI. |
| Cost | Free. **Requests for static assets are free and unlimited** on every plan, and with no Worker script nothing is billed. Limits: 20,000 files per version and 25 MiB per file, far more than we need. The 100,000 requests a day limit only applies if we add Worker code later. |
| Previews | Yes. `wrangler versions upload --preview-alias pr-42` gives a stable `pr-42-daybook.<account>.workers.dev` URL without touching production. Since September 2026 there are also full "Worker Previews" (`wrangler preview`, or automatic through Workers Builds, which comments the URL on the PR). |
| Domain | `daybook.<account>.workers.dev` for free. A custom domain needs the domain's DNS on Cloudflare, which is free, though the domain itself costs about £10 a year. |
| Solidity | Solid. It's a large global CDN, and the wasm MIME type and HTTPS are handled for us. Previews only work on `workers.dev`, and only with an API token (not OIDC) in CI. |

### Option B: Netlify

The classic static host. Deploy previews per PR, `_headers` and `_redirects` files, and a custom domain on the free plan.

| | |
|---|---|
| Ease | Easiest Git integration, with nothing to configure for previews. |
| Cost | Accounts created since September 2025 are on a **credit plan: 300 credits a month on free**. Bandwidth costs 20 credits per GB, and **each production deploy costs 15 credits**. Deploy previews are free. That's at most 20 production deploys a month, less whatever bandwidth uses. When credits run out, **the site pauses until next month**. With Claude Code opening small PRs, 20 merges a month is a real limit, and a paused app at the gym would be awful. |
| Solidity | Solid platform. The pricing model is the problem. |

### Option C: Vercel (Hobby)

| | |
|---|---|
| Ease | Easy. Preview per PR with a PR comment, plus headers and rewrites in `vercel.json`. |
| Cost | Free for non-commercial personal use, which fits us. 100 GB transfer and 1M CDN requests a month. If a Hobby team goes over, Vercel can **pause it for up to 30 days**. We won't get near that, but a pause would last a long time. |
| Solidity | Solid, but the platform is built around Next.js and serverless functions we won't use. |

### Considered and dropped

- **GitHub Pages.** It's free and lives where the code is. But from memory: no custom headers (so no long cache on `/assets/` and no short cache on `sw.js`), no SPA fallback beyond a `404.html` trick, and no preview per PR. It's too limited for the staging flow.

### Recommendation

**Option A: Cloudflare Workers with static assets only.** It's genuinely free with no pausing and no deploy counting, previews per PR work well, and there's room to add a Worker later if we ever need one.

`public/_headers` would be:

```
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: no-cache
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
```

There are no COOP/COEP headers (see Decision 2). A Content-Security-Policy is worth adding once the list of origins settles (Supabase and PowerSync URLs, plus `wasm-unsafe-eval` for SQLite).

**Server-side code stays on Supabase.** The judge's Claude key, web push sending (with `pg_cron`) and probably the MCP server go in Supabase Edge Functions. That's 500,000 invocations a month free and 150 s wall-clock time per request, enough for a streamed Haiku answer. They deploy with `supabase functions deploy` in the same pipeline as the migrations. One catch: if the free Supabase project pauses (brief 01), the judge pauses with it. Briefs 06 and 09 can revisit this. Cloudflare Workers would be the fallback for any of them.

## Decision 4: CI/CD

The repo is public (Crispioso/daybook), main is protected, and every change comes in by PR. One useful correction to brief 01: **GitHub Actions minutes are free and unlimited on standard runners for public repositories** (from memory; brief 01 quoted the 2,000-minute private limit). Cost isn't a reason to skip any check.

### Option A: Cloudflare Workers Builds (Git integration)

Cloudflare builds and deploys from GitHub on its own, with previews on every branch and a PR comment.

- **Easy:** nothing to write.
- **Weak spot:** it doesn't know about our migrations. On merge it would deploy the app at the same moment GitHub Actions runs `supabase db push`, so **the new app could go live before the schema it needs**, which breaks rule 1 above. Its free plan also allows one build at a time and 3,000 build minutes a month.

### Option B: Everything in GitHub Actions

One pipeline does checks, previews, migrations and the app deploy, in a fixed order. Wrangler is just a CLI step.

- **Easy or hard:** medium. There are three workflow files, but Claude Code can write them.
- **Solid:** the order is guaranteed with `needs:`, the same production approval gate covers database and app together, and there's one place to look when something fails.

### Recommendation: Option B

| Workflow | When | What it does |
|---|---|---|
| `ci.yml` | Every PR | **App:** install, typecheck, lint, unit tests, `vite build`, and a Playwright smoke test that loads the built app, goes offline (`context.setOffline(true)`), reloads, and checks the shell opens and a local write sticks. **Database:** brief 01's checks (Supabase in CI, migrations from scratch and on the latest dump, pgTAP, Squawk). **Preview:** build with the staging config, run `wrangler versions upload --preview-alias pr-<number>`, and comment the URL on the PR. |
| `deploy.yml` | Push to main | Job 1 `database`: `supabase db push`, deploy PowerSync sync rules, `supabase functions deploy`. Job 2 `app` (`needs: database`): build with the production config, then `wrangler deploy`. A `concurrency` group so two merges never interleave. Optional GitHub Environment approval on production, which covers both jobs. |
| `backup.yml` | Nightly | Brief 01's `supabase db dump`. |

Details that matter:

- **Run `supabase db push` on every merge, even app-only ones.** It does nothing when there are no new migrations, and it keeps the `needs:` order simple. Path filters can come later if runs feel slow.
- **Rollback is `wrangler rollback`** to the previous app version. Phones see it as just another update. Expand, then contract means the older app still works with the newer schema.
- **Secrets:** `CLOUDFLARE_API_TOKEN` (scoped to Workers edit) and `CLOUDFLARE_ACCOUNT_ID`, next to brief 01's Supabase and PowerSync secrets. The Supabase URL, publishable key and PowerSync URL end up in the browser bundle anyway, so they go in Actions **variables**, not secrets.
- **Public repo and forks:** PRs from forks don't get secrets, so the preview and dump-rehearsal steps must skip themselves there (`if: github.event.pull_request.head.repo.full_name == github.repository`). Our own branches and Claude Code's branches work normally.
- **Supabase Auth redirect URLs** must allow the preview hostnames (`https://pr-*-daybook.<account>.workers.dev/**`) as well as production. That belongs to brief 03, but it blocks sign-in on previews if missed.

## Recommendation

- **Framework:** Vite 8 + React 19 + TanStack Router, as a pure SPA with no SSR. PowerSync's reference Vite setup works unchanged. TanStack Start stays an easy upgrade if a real need appears.
- **PWA:** vite-plugin-pwa with `injectManifest`, a small `src/sw.ts` on Workbox, a "New version · Reload" prompt, the wasm files precached, a manifest with maskable icons and shortcuts, and our own install button.
- **Data safety on the device:** use `SimpleOpfsVFS` explicitly with IndexedDB as the fallback, never the silent in-memory fallback. Call `storage.persist()`. Add a `client_heartbeat` table so old app versions are visible before contract steps.
- **Hosting:** Cloudflare Workers with static assets only, free with no pausing, previews per PR on `workers.dev`, and a `_headers` file. No COOP/COEP.
- **Server code:** Supabase Edge Functions for the judge, push sending and probably MCP, deployed by the same pipeline.
- **CI/CD:** all in GitHub Actions. Checks and a preview on every PR. On merge, the database goes first, then the app.

**Fallbacks:** if Cloudflare turns out awkward, Vercel Hobby is the easiest swap (static files, so nothing in the app changes). If we ever really want framework server functions, move to TanStack Start in SPA mode on the same Cloudflare account.

**Fold into brief 01's spike:** scaffold Option A with vite-plugin-pwa, deploy one preview to Cloudflare, install it on the Android phone, and check in airplane mode that the app opens, the wasm loads from the precache, a write lands in SQLite, and it syncs when the signal comes back. Also confirm which VFS ended up in use and that `storage.persist()` returned true.

## Conflicts with brief 01

- **Settled: staging comes in M1, so previews point at staging.** Original note: **preview deploys need a backend, and brief 01 delays staging until M2.** Until staging exists, a preview build can only point at production Supabase and PowerSync. That's fine for UI-only PRs, but it touches real data, and a PR with a new migration won't have its schema in production until merge, so its preview will break on the new parts. **Proposal:** for M1, previews point at production and are used with care (or with a separate test user). Bring the staging pair forward as soon as a PR needs a preview with schema changes, and certainly before M2 as brief 01 says. If that doesn't feel safe, we could build previews against a per-PR local stack in CI only for tests, and skip the hosted preview.
- **Order of deploys.** Brief 01 says the pipeline deploys migrations on merge. This brief makes that a hard ordering rule: **migrations, sync rules and functions first, the app second, in one workflow.** That isn't a conflict, but it rules out Cloudflare's own Git integration for production.
- **Actions minutes.** Brief 01 quotes 2,000 free minutes a month. That's the private-repo figure, and the repo is public, so minutes are unlimited. Good news, not a problem.
- **"Old clients can't be seen."** The `client_heartbeat` idea partly answers this, for devices that have synced at least once since updating. Brief 01's "wait a couple of weeks before contracting" rule still stands for devices that haven't.

## Open questions

- ~~Does anyone use an iPhone?~~ Decided: not yet, but support it as secondary (see the decisions at the top). Original note: The partner (M2) and the playgroup (M3) might. PowerSync currently advises `OPFSCoopSyncVFS` for Safari because of a WebKit bug. iOS installs PWAs differently (Share → Add to Home Screen) and has its own web push rules. This is worth knowing before M2.
- ~~Staging timing.~~ Decided: M1. Original note: should the staging Supabase and PowerSync pair come in for M1 so previews have a safe backend, or is "previews use production with care" fine until M2? (See conflicts.)
- ~~Custom domain.~~ Decided: buy one (issue #3), probably a personal domain with the app on a subdomain. Original note: is `daybook.<account>.workers.dev` fine, or do we buy a domain (about £10 a year) and move its DNS to Cloudflare? A stable domain matters most once friends install the app, because the PWA's identity is tied to its origin. **Changing the domain later means everyone reinstalls and re-syncs.** So decide before M2 or M3.
- ~~Production approval.~~ Decided: merge deploys. Original note: should merge deploy straight away, or wait for a GitHub Environment approval? This is the same question as brief 01, and the answer should cover database and app together.
- **Workers Builds vs Actions for previews only.** Cloudflare's own previews (with PR comments) are less code, but production must stay in Actions for ordering. Is two systems worth saving one workflow job? Probably not.
- **Worker Previews on the free plan.** Cloudflare's September 2026 Worker Previews announcement doesn't say whether they're on the free plan. `wrangler versions upload --preview-alias` is the documented free path, so that's the default.
- **Precaching wasm.** PowerSync's demo only raises the size limit. Check in the spike whether `wasm` needs adding to `globPatterns`, and that the worker and wasm files are in the precache manifest.

## Build notes

What the recommendation implies, so the build can be split into tasks later. No code is scaffolded yet.

### Project layout

```
daybook/
├─ index.html                 # theme-color meta for light and dark
├─ vite.config.ts             # react, TanStack Router plugin, VitePWA (injectManifest), PowerSync settings
├─ pwa-assets.config.ts       # icon generation from one SVG
├─ wrangler.jsonc             # assets-only Worker: ./dist, SPA fallback
├─ public/
│  ├─ _headers                # cache rules (see Decision 3)
│  └─ icon.svg
├─ src/
│  ├─ main.tsx                # router, providers, SW registration
│  ├─ sw.ts                   # Workbox precache + NavigationRoute; push handlers later (M4)
│  ├─ routes/                 # file-based routes (TanStack Router)
│  │  ├─ __root.tsx
│  │  ├─ index.tsx
│  │  ├─ workouts/…
│  │  └─ shopping/…
│  ├─ core/
│  │  ├─ auth/                # Supabase Auth client and session (brief 03)
│  │  ├─ db/                  # PowerSync schema, connector/upload handler, VFS choice, provider
│  │  ├─ pwa/                 # update prompt, install button, storage.persist, APP_VERSION, heartbeat
│  │  └─ ui/                  # design kit (brief 04)
│  └─ modules/
│     ├─ _template/           # module template: routes, schema slice, screens
│     ├─ workouts/
│     └─ shopping/
├─ supabase/                  # brief 01: migrations/, tests/, functions/ (judge, push, mcp)
├─ powersync/                 # sync rules / streams config
├─ e2e/                       # Playwright, including the offline smoke test
└─ .github/workflows/         # ci.yml, deploy.yml, backup.yml
```

### Packages

- Runtime: `react`, `react-dom`, `@tanstack/react-router`, `@powersync/web`, `@powersync/react`, `@supabase/supabase-js`, `workbox-window`, and `workbox-precaching` and `workbox-routing` (used in `sw.ts`).
- Dev: `vite`, `@vitejs/plugin-react`, `@tanstack/router-plugin`, `vite-plugin-pwa`, `@vite-pwa/assets-generator`, `typescript`, `wrangler`, `supabase`, `@playwright/test`, `vitest`.
- Maybe later: `@powersync/tanstack-react-query` or `@tanstack/powersync-db-collection` (wait for 1.0).

Versions checked on npm on 21 December 2026: vite 8.4.5, react 19.3.1, @tanstack/react-router 1.171.0, @powersync/web 2.7.2, @powersync/react 2.3.1, vite-plugin-pwa 2.0.0, wrangler 4.176.2, supabase CLI 3.7.0.

### Key config points

- `vite.config.ts`: `optimizeDeps.exclude: ['@powersync/web']`, `worker.format: 'es'`, `define: { APP_VERSION }`, and `VitePWA({ strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'prompt', injectManifest: { globPatterns: [...with wasm], maximumFileSizeToCacheInBytes: 5 * 1024 * 1024 }, manifest: {...} })`.
- `wrangler.jsonc`: `name: 'daybook'`, today's `compatibility_date`, `assets: { directory: './dist', not_found_handling: 'single-page-application' }`, no `main`.
- Environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_POWERSYNC_URL`, set per build (production or staging) from Actions variables.

### Commands (`package.json` scripts)

| Script | Runs |
|---|---|
| `dev` | `vite`, on the local Supabase and PowerSync from brief 01 |
| `build` | `tsc --noEmit && vite build` |
| `preview` | `vite preview`, which is the way to test the service worker and offline mode locally |
| `test` | `vitest run` |
| `e2e` | `playwright test`, against `vite preview` |
| `icons` | `pwa-assets-generator` |
| `deploy` | `wrangler deploy`, from CI only |
| `deploy:preview` | `wrangler versions upload --preview-alias pr-$PR`, from CI only |

### Work that can be split up

1. Scaffold: Vite, React, TanStack Router, the module template folder, and typecheck and lint.
2. PWA: `sw.ts`, manifest, icons, update prompt, install button, persist check, and the offline Playwright test.
3. Data core: PowerSync and Supabase wiring, the VFS choice, the upload handler, and `client_heartbeat`. This is brief 01's spike.
4. Hosting and pipeline: Cloudflare account and token (**the owner has to create these**), `wrangler.jsonc`, `_headers`, and the three workflows.
5. Design kit: brief 04.

## Sources (checked 21 December 2026)

- PowerSync: [JavaScript Web SDK reference](https://docs.powersync.com/client-sdks/reference/javascript-web.md) (`ssrMode`, `enableMultiTabs`, `vfs: 'auto'`); [VFS and multi-tab support](https://github.com/powersync-ja/powersync-docs/blob/main/client-sdks/reference/javascript-web-storage.mdx) (VFS table, the in-memory fallback, the Safari advice, cross-origin isolation only for the experimental option); [`vfs.ts` source](https://github.com/powersync-ja/powersync-js/blob/main/packages/web/src/db/adapters/wa-sqlite/vfs.ts); [react-supabase-todolist demo `vite.config.mts`](https://github.com/powersync-ja/powersync-js/tree/main/demos/react-supabase-todolist) (vite-plugin-pwa, 5 MB precache limit, `optimizeDeps.exclude`, `worker.format: 'es'`); [maintainer comment on COOP/COEP](https://github.com/powersync-ja/powersync-js/pull/418); [Safari multi-tab issue #785](https://github.com/powersync-ja/powersync-js/issues/785).
- [vite-plugin-pwa releases](https://github.com/vite-pwa/vite-plugin-pwa/releases) (1.3.0 adds Vite 8, 2.0.0 in October 2026) and peer dependencies from `npm view`.
- [Vite 8 announcement](https://vite.dev/blog/announcing-vite8).
- [TanStack Start SPA mode](https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode); [TanStack DB SSR guidance](https://tanstack.com/db/latest/docs/guides/ssr.md).
- [React Router v8 announcement](https://remix.run/blog/react-router-v8) and [SPA how-to](https://reactrouter.com/how-to/spa).
- [SvelteKit 3 on Netlify](https://www.netlify.com/changelog/2026-10-01-sveltekit-3/) and the [SvelteKit 3 migration guide](https://next.svelte.dev/docs/kit/migrating-to-sveltekit-3). These came from search summaries and weren't read in full.
- Cloudflare: [Workers static assets billing and limits](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations); [Workers limits](https://developers.cloudflare.com/workers/platform/limits); [SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/); [custom headers](https://developers.cloudflare.com/workers/static-assets/headers/); [version and preview URLs](https://developers.cloudflare.com/workers/configuration/previews/); [Worker Previews changelog, 22 September 2026](https://developers.cloudflare.com/changelog/post/2026-09-22-worker-previews/); [Workers Builds limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/); [Pages to Workers migration](https://developers.cloudflare.com/workers/static-assets/migrate-from-pages/).
- Netlify: [credit-based plans](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) and [pricing](https://www.netlify.com/pricing/). The figure of 15 credits per production deploy comes from a search summary of the pricing page. Check it before relying on it.
- Vercel: [Hobby plan](https://vercel.com/docs/plans/hobby) and [fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines).
- Supabase: [Edge Functions pricing](https://supabase.com/docs/guides/functions/pricing) and [limits](https://supabase.com/docs/guides/functions/limits). One third-party article gave a different invocation limit. The official 500,000 a month is used here.
- Install and storage: [web.dev install criteria](https://web.dev/articles/install-criteria); [Chrome blog on install criteria](https://developer.chrome.com/blog/update-install-criteria) (says a fetch handler is still needed for the prompt, which disagrees with the web.dev page; moot for us); [WebAPKs](https://web.dev/articles/webapks); [persistent storage](https://web.dev/articles/persistent-storage).
- **From memory, not checked today:** free unlimited Actions minutes for public repos; GitHub Pages' lack of custom headers and PR previews; Supabase Auth allowing wildcard redirect URLs; Android Chrome's OPFS support; a custom domain on Workers needing Cloudflare DNS.
