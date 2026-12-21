# CLAUDE.md

Daybook is a personal, modular, offline-first web app. See README.md for its status.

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

- Day types are push, pull, and legs and abs. Each has a mostly fixed exercise list plus a backlog.
- An exercise can have several equipment variants, for example "black (slot 10)" or "with straps". Each variant has its own goals and free-text setup notes.
- Each exercise has about 4 sets, and the weight usually drops each set. Each set has a **goal** and a **latest** result. Latest is shown only when it differs from the goal.
- The app never suggests weights and never changes goals. The user updates goals by hand.
- Save every attempt from day one, so history and charts can be added later.
- One gym only.

## Design

- Calm and minimal, with light and dark themes from the start.
- Our own visual design, built on headless primitives and mature libraries. No third-party visual kit.
- Mobile first, with tap targets of at least 48 px.

## Working here

- Write research and technical exploration to `docs/research/NN-topic.md`. Numbers follow the briefs in the plan, for example `01-offline-sync.md`. Each file should cover the question, 2 or 3 options with trade-offs (easy or hard, cheap or costly, solid or hacky), a recommendation and any open questions.
- Keep README.md's status up to date when a milestone moves.
- Every change goes through a pull request; never push to main. Crispin merges. Claude never merges its own PRs, including from scheduled tasks.
- Track work in GitHub issues on the Daybook board (github.com/users/Crispioso/projects/1). Gaps that aren't one-way doors get an issue for later rather than work now.
- There's no app code yet. Add build and run commands here once the stack is chosen.
