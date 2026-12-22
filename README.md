# Cairn

A personal app for everyday life, installable on Android and usable offline. It's built as modules on a shared core: gym workouts, a shopping list shared with my partner, an MTG rules judge for my playgroup, and reminders later.

The app is called Cairn. It was "Daybook" while planning.

## Status

**M0 · Design and plan** (nearly done)

- [x] Project plan, plus suggested updates waiting to be accepted in the plan doc (briefs 10 and 11, the M1 delivery basics, new decisions, the Cairn name)
- [x] Tech briefs answered and stack picked: 01–03, 10 and 11 in `docs/research/`
- [x] Spike passed on a real Android phone (installed PWA, offline writes sync on reconnect)
- [x] Live at https://cairn.loymtie.app, with sign-in codes emailed from `mail.loymtie.app` via Resend
- [x] Module structure and lint-enforced boundaries (see "Adding a module" in CLAUDE.md)
- [ ] Design system, light and dark (started; draft linked below)
- [ ] Workout screens designed and chosen

**Next up: M1 · Workouts.** The tasks are on the [Cairn board](https://github.com/users/Crispioso/projects/1) under the M1 milestone. Start with these, which can run in parallel:

1. Workout data model and migrations (needs Crispin's Keep workout note to seed real data)
2. UI foundation: headless library, icons, design tokens
3. PR checks in CI: a throwaway backend plus e2e
4. Staging environment (Crispin creates a `cairn-staging` Supabase project and a token scoped to it)

Then the screens (home, session, exercise detail, app shell), the deploy pipeline and monitoring basics. M1 is done when the Keep note is retired after 2 weeks at the gym.

**Open questions for Crispin:** design the workout screens together before building, or build from the design system draft and adjust on the phone?

## Running locally

You need Node 22, npm and Docker (OrbStack is fine).

```sh
npm install
npm run backend:start   # local Supabase + self-hosted PowerSync; writes .env.local
npm run dev             # http://localhost:5173
npm run backend:stop    # when you're done
```

Sign in as `test@cairn.test`. Sign-up is off, so only existing users get a code. Read the code in Mailpit at http://127.0.0.1:55324.

Other commands: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run e2e` (Playwright, needs the backend running). Local ports are offset (Supabase on 553xx, PowerSync on 8080) so Cairn can run beside another local Supabase project.

## Links

- [Project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq): goals, scope, milestones, decisions, briefs. This is the source of truth for what we build and why.
- [Design system (draft)](https://claude.ai/artifact/WKdZBrnH4PJ5iB5AjmATzz)
- [Early brainstorm](https://claude.ai/artifact/GSqGh25p7j7ko1XMBWhNLK), kept for background.

## Folders

- `docs/research/`: one file per technical brief, with the options, trade-offs and a recommendation.
- `src/`: the app. `supabase/`: migrations and local config. `powersync/`: sync config and the local Compose file. `e2e/`: Playwright tests.
