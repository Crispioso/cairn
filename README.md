# Cairn

A personal app for everyday life, installable on Android and usable offline. It's built as modules on a shared core: gym workouts, a shopping list shared with my partner, an MTG rules judge for my playgroup, and reminders later.

The app is called Cairn. It was "Daybook" while planning.

## Status

**M0 · Design and plan** (in progress)

- [x] Project plan
- [ ] Design system, light and dark (started)
- [ ] Workout screens designed and chosen
- [ ] Tech briefs answered, stack picked

Next up: **M1 · Workouts**.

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
