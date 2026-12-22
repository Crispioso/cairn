# CLAUDE.md

Cairn is a personal, modular, offline-first web app. See README.md for its status.

## Source of truth

The project plan is at https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq. It covers goals, scope, milestones, decisions and the technical briefs. Read it with the Claude Docs tools if you can. If you can't, the summary below is enough to work from. Don't contradict the plan; if you think it's wrong, say so and propose the change.

## Key decisions

- One installable web app (PWA) with modules on a shared core: sign-in, data, offline sync, design kit and a module template. Native Android only if a feature truly needs it.
- Build order: M1 Workouts → M2 Shopping list (shared with my partner) → M3 MTG judge (playgroup, invite only) → M4 extras (history and charts, reminders, meal ideas, MCP, voice from the Google speaker).
- Every need gets its own screen. AI and MCP are add-ons, never the only way in.
- Offline first: core features must work with no signal and sync later.
- The MTG judge uses Claude Haiku in the app, behind a provider interface so it can be swapped.
- Running cost should be near zero. Prefer free tiers.
- Few users: me, my partner and a handful of friends. No public sign-up.

## Workouts rules

- Day types are push, pull, and legs and abs, plus a weekly mix day (some push and pull, fewer exercises). Each has a mostly fixed exercise list plus a backlog. One exercise can appear on several days and keeps one history.
- An exercise can have several equipment variants, for example "black (slot 10)" or "with straps". Each variant has its own goals and free-text setup notes.
- Each exercise has about 4 sets, and the weight usually drops each set. Each set has a **goal** and a **latest** result. Latest is shown only when it differs from the goal.
- The app never suggests weights and never changes goals. The user updates goals by hand. Every goal change is kept, so goals can be shown over time.
- Save every attempt from day one, so history and charts can be added later.
- One gym only.

## Design

- Calm and minimal, with light and dark themes from the start.
- Our own visual design, built on headless primitives and mature libraries. No third-party visual kit.
- Mobile first, with tap targets of at least 48 px.

## Picking up work

- Read README.md's Status first, then the [Cairn board](https://github.com/users/Crispioso/projects/1) (GitHub issues, grouped by milestone). Issues labelled `needs-you` wait on Crispin.
- Hosting and deploys: `docs/hosting.md` lists what lives where (Supabase project, PowerSync instance, Cloudflare Worker, Resend) and which steps are manual. There's no deploy pipeline yet, so production is deployed by hand with `npm run deploy`. Say so whenever you do it.
- Credentials are never in the repo. Ask Crispin for any token you need through a secure input, never in chat. Tokens are scoped narrowly (Supabase per project), so a new project needs a new token.
- Crispin prefers plain explanations: say what an issue or PR is, not just its number. Cheaper models may do well-defined work, but review and re-run their checks before opening a PR.

## Working here

- Write research and technical exploration to `docs/research/NN-topic.md`. Numbers follow the briefs in the plan, for example `01-offline-sync.md`. Each file should cover the question, 2 or 3 options with trade-offs (easy or hard, cheap or costly, solid or hacky), a recommendation and any open questions.
- Keep README.md's status up to date when a milestone moves.
- Stack: Vite 8, React 19, strict TypeScript, TanStack Router (file routes, pure SPA), PowerSync web SDK on Supabase, vite-plugin-pwa in `injectManifest` mode (`src/sw.ts`). Node 22 and npm; use `npx supabase` (a devDependency), not a global CLI. Docker is needed for the local backend.
- Commands:
  - `npm install`, then `npm run backend:start` (Supabase plus self-hosted PowerSync; writes `.env.local`). `npm run backend:stop` stops it, `npm run backend:reset` wipes the local database and starts again.
  - `npm run dev` (Vite), `npm run build`, `npm run preview` (the way to try the service worker).
  - `npm run typecheck`, `npm run lint`, `npm run format` / `format:check`, `npm test` (Vitest).
  - `npm run e2e` (Playwright, Chromium and WebKit) needs the backend running; it builds a test bundle itself. Read `e2e/README.md` for what it can and can't prove.
- Layout: `src/core/` is the shared core (`auth`, `db`, `pwa`, `ui`, plus `module.ts`, the module contract, and `modules.ts`, the one list of enabled modules). `src/modules/<id>/` holds a module (`module.ts`, `schema.ts`, `data/`, `screens/`, tests beside the code); `src/modules/_template/` is the copy-me starter and is not enabled. `src/routes/` is thin file routes that import screens. Also `supabase/` (migrations and config), `powersync/` (sync config and local Compose file) and `e2e/` (Playwright). Lint enforces the boundaries.
- Database changes: new migration in `supabase/migrations/`, then update `src/core/db/schema.ts` and `powersync/sync-config.yaml` together. Never edit the schema by hand in Studio.
- Every change goes through a pull request; never push to main. Crispin merges. Claude never merges its own PRs, including from scheduled tasks.
- Track work in GitHub issues on the Cairn board (github.com/users/Crispioso/projects/1). Gaps that aren't one-way doors get an issue for later rather than work now.

## Adding a module

1. Copy `src/modules/_template/` to `src/modules/<id>/` (lower case, for example `shopping`). Edit `module.ts` (id, name, icon, nav, `requiredFlag`, `tablePrefix`) and `schema.ts` (PowerSync tables). Add `data/` and `screens/`; keep tests next to the code.
2. Add the module to `src/core/modules.ts`. That is the only core file that may import a module. The core builds the PowerSync schema from each module's `tables` and checks the table prefix.
3. Add thin route files in `src/routes/<id>/` that use `beforeLoad: requireUser` and import a screen. Nav entries are not rendered yet; reach screens by route.
4. Backend: tables are prefixed with the module's table prefix (`workout_*`, `shopping_*`). Every table has `space_id`, the three policies using `private.has_module(space_id, '<module id>')`, column-level update grants, the `private.stamp_row` or `stamp_row_editable` trigger, and a place in the `powersync` publication; copy the pattern in `20261222120100_workout_model.sql`. A personal space's id is its user's id (`personalSpaceId` in `src/core/db/schema.ts`). Name migrations `<timestamp>_<module>_<what>.sql`, for example `20270105090000_shopping_item.sql`. `20261221120000_workout_attempt.sql` predates this and is applied in production, so it keeps its name. Add a section with a comment header to `powersync/sync-config.yaml`, and keep `schema.ts` in step with both.
5. Tests: a pgTAP test for the module's row-level security in `supabase/tests/database/` (run with `npx supabase test db`; `workouts_access.test.sql` is the example), and an e2e test that the module's screen works and that another user can't read its rows.
6. Lint boundaries (`npm run lint`): `core` never imports `modules` (except `src/core/modules.ts`), a module never imports another module (move shared code to `core`), and `routes` may import both. Never rename a table, storage key or the database file name of a live module.
