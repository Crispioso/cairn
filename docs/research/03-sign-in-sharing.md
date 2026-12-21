# 03 · Sign-in and sharing

Brief 03 from the [project plan](https://claude.ai/artifact/XhGKmsJdWSiVT9GhW1JKmq).

> **Decisions after review (21 December 2026)**
>
> - **A domain will be bought** for sign-in email and a stable app address (issue #3).
> - **Staging comes in during M1**, not M2. It's the backend for preview deploys and gets a smoke test after each deploy.
> - **Merging to main deploys straight to production.** main is protected, and the automated PR tests ([brief 10](10-testing-ci.md)) are the gate. On merge: staging first, then production, with an automatic app rollback if the production smoke test fails.
> - **iPhone is supported but secondary:** Safari's storage engine, an "Add to Home Screen" help screen, and WebKit in the tests. No real-device testing until someone uses one.

## The question

How do people sign in, how do they get an account when there's no public sign-up, and how does the app decide who sees which module?

| Module | Who | Notes |
|---|---|---|
| Workouts (M1) | Owner only | Must work offline at the gym. |
| Shopping list (M2) | Owner and partner | One shared list, live sync, works offline. |
| MTG judge (M3) | Owner and a playgroup of a few friends | Calls Claude Haiku from the server, so it must know who is asking and limit use. Reads Archidekt decks. |
| Reminders (M4) | Owner only | |

About 5 to 10 users, forever. No public sign-up and no payments.

This brief builds on [brief 01](01-offline-sync.md): **Supabase (Postgres) + PowerSync**. Supabase Auth issues the tokens. PowerSync checks them and uses them to decide which rows each device gets. Migrations live in git and pgTAP tests run in CI, so the access rules must be testable there.

Shared constraints: offline first, a handful of users, running cost near zero, one builder, one installable PWA on Android, and a module template that makes adding modules easy.

## What has to hold, whatever we pick

These shape every decision below, so they come first.

1. **The app must open and work offline with an expired token.** A Supabase access token lasts 1 hour by default. Someone opening the app at the gym after a week away will always have an expired one. That must not matter: reads and writes go to local SQLite, and the token is only needed to sync.
2. **Signing in is rare.** On the free plan, Supabase refresh tokens never expire, and session time limits (time-box, inactivity timeout) are Pro only. So each person signs in once per device and stays signed in until they sign out. That makes sign-in emails rare, a few a year.
3. **Access is enforced on the server, twice.** Postgres RLS protects reads and writes through the Supabase API. PowerSync reads the database through replication and **does not use RLS**, so its sync streams must apply the same rules again. The UI only hides things for convenience. It is never the security.
4. **Nothing anyone types in the app can create an account.**

## Decision 1: sign-in method

### The Android PWA problem

An installed PWA on Android is a separate window from Chrome. A magic link in an email is opened by the mail app, usually in Chrome or a Custom Tab, **not in the installed app**. The sign-in may then land in the browser while the PWA stays signed out. Workarounds exist (a "bridge" page that hands the token to the PWA), but they are fiddly and depend on how Android routes the link. Whether a Chrome-installed WebAPK captures the link depends on the mail app and the Android version, so it can't be relied on. (This is from a community thread plus memory, not official Android docs.)

A code that the user types into the app avoids the whole problem. The app that asked for the code is the app that receives the session.

### Option A: email one-time code (OTP)

The user types their email, gets a 6-digit code, and types it into the app. In Supabase this is `signInWithOtp({ email, options: { shouldCreateUser: false } })` then `verifyOtp({ email, token, type: 'email' })`. The email template shows `{{ .Token }}` instead of a link.

| | |
|---|---|
| Ease | Easy. Two calls and one screen with two steps. Nothing to register with Google, no redirects, no deep links. |
| Cost | Free in Supabase. **But it needs a real email sender** (see "Email sending" below): the built-in sender only delivers to members of the Supabase organisation, at 2 emails an hour. |
| Solidity | Solid. It works the same in the browser, the installed PWA and on a laptop. Codes expire (1 hour by default, can be shortened) and can be requested once every 60 seconds. With `shouldCreateUser: false` and sign-up turned off, an unknown email gets an error and no account. |
| Fit | Best fit for the PWA. The only friction is switching to the mail app to read the code, and that happens once per device. |

### Option B: Google sign-in (OAuth)

`signInWithOAuth({ provider: 'google' })` redirects to Google and back.

| | |
|---|---|
| Ease | Medium. It needs a Google Cloud project, an OAuth consent screen and redirect URLs for each environment (local, staging, production). |
| Cost | Free. No email sender is needed for sign-in. |
| Solidity | Good in a normal browser. In an installed PWA the redirect leaves the app's scope, so Android shows it in a browser-style window and should come back to the app afterwards. I believe this works in Chrome-installed PWAs, but it's from memory and needs testing on the phone. It also assumes everyone has a Google account, and invite-only needs care: a pre-created user has to be linked to their Google identity by matching email. |
| Fit | One tap is nice, but it adds a Google dependency and more setup for a sign-in that happens a few times a year. |

### Option C: passkeys

Supabase launched passkeys in **beta in May 2026**. The JS docs still call it experimental ("the API may change without notice"), and it needs an opt-in flag on the client.

| | |
|---|---|
| Ease | Medium. Passkeys can only be **added to an existing, confirmed account**, so we still need A or B for the first sign-in on each account. |
| Cost | Free as far as we can tell. The docs don't say which plans include it. |
| Solidity | Not yet. It's experimental, and the docs say nothing about Chrome on Android or installed PWAs. |
| Fit | A nice add-on later (fingerprint instead of a code on a new device), not a foundation. |

### Sessions and offline

Facts, from the Supabase sessions docs:

- The access token (JWT) lasts 1 hour by default. Leave it at that.
- Refresh tokens never expire, and each can be used once (with a 10 second grace period). Reusing an old one outside that window ends the whole session.
- supabase-js keeps the session in `localStorage` and refreshes it shortly before it expires. In the browser it pauses refreshing while the tab is hidden and checks again when it's visible.

What the docs **don't** spell out is offline behaviour, so the app must be written defensively:

- **Decide "signed in" from the stored session, not from the network.** At start-up, read the stored session (even if its access token has expired) and take the user id from it. Never call `getUser()` before showing the app, because that needs the network. rogy-tracker did exactly this on the server (`fetchUser` with `getUser()` in `__root.tsx`), which can't work offline.
- **Sign out only when the server says no.** A failed refresh because of no signal (`AuthRetryableFetchError`, use `isAuthRetryableFetchError`) is not a sign-out. Only a real rejection (refresh token revoked or already used, user deleted or banned) should send the user to the sign-in screen. Reports for the Swift and Flutter SDKs show the session being removed after a non-retryable error, and kept after network errors. The spike must confirm supabase-js behaves the same.
- **PowerSync only needs the token to sync.** The connector's credentials function returns the current Supabase access token. When it's expired or missing, PowerSync can't connect and keeps retrying, but local reads and writes carry on, and queued writes upload once a fresh token is available. The SDK calls `invalidateCredentials()` before expiry and when the service rejects a token, which is where we refresh the Supabase session.
- **Signing out must not lose data.** If the upload queue isn't empty, warn before signing out, because `disconnectAndClear()` wipes the local database, queued writes included.
- **Auth is client-side only.** Because the server can't be reached offline, the session lives in the browser and the app shell never waits for a server-side auth check. The cookie-based `@supabase/ssr` setup from rogy-tracker doesn't suit this. Brief 02 should know this if it picks a framework with server rendering.

### Recommendation

**Email OTP codes (Option A)**, with sign-up off. Add **passkeys** as an optional second way in once they're stable and tested on the phone. Keep Google sign-in as a fallback only if email delivery turns out to be a problem.

## Email sending

The built-in Supabase sender is **not usable** for this app: it only sends to addresses in the Supabase organisation's team, it's limited to **2 emails an hour on every plan**, and it has no delivery promise. The partner and friends aren't team members.

| Option | Ease | Cost | Notes |
|---|---|---|---|
| **Resend** via custom SMTP | Easy. Paste SMTP details into Supabase (or `config.toml`). | Free tier: 3,000 emails a month, 100 a day, 3 domains. | Needs a **domain you own** with SPF, DKIM and DMARC records. We'd use a few emails a year. |
| Brevo, Postmark, AWS SES, ZeptoMail | Similar. | Free or near-free tiers. | All listed by Supabase. Some allow a single verified sender address without a domain, but deliverability to Gmail is worse without your own domain (from memory). |
| No sign-in email at all | Medium. | Free. | A script calls the admin API's `generateLink`, which returns a code without sending anything, and the owner passes it on by message. Fine as a backup, too manual as the main way. |

With custom SMTP set in the dashboard, Supabase allows 30 auth emails an hour, which is plenty. **Recommendation: Resend on a domain we own.** If there's no domain yet, buying one is the only cost in this brief (roughly £10 a year). That's a small step away from "free", so it's flagged in the open questions.

## Decision 2: invite only

### Turning off public sign-up

Set `enable_signup = false` in `supabase/config.toml` under both `[auth]` and `[auth.email]`, and push it to the hosted projects with the Supabase CLI (`supabase config push`) so the setting lives in git, not only in the dashboard. Admin-created users and invites still work with sign-up off. A Supabase CLI pull request describes exactly this setup ("invites accepted, OTP works, self-signup blocked"), and community guides agree. There's no official statement of it in the docs, so the spike should check it: try to sign in with an unknown email and expect an error.

The client also passes `shouldCreateUser: false`, as a second guard.

rogy-tracker left `enable_signup = true` and shipped a `/signup` route with `signUp()`. Daybook should have no sign-up code at all.

### How people get an account

**Option 1: invite email from the dashboard or `inviteUserByEmail`.** It sends a link to set up the account. Easy, but it's a **link**, so it has the PWA problem above, and it means editing the invite template too. The person also still needs adding to the right groups by hand.

**Option 2: pre-create the user plus an invite record (recommended).** A script run by Claude Code (or a GitHub Action started by hand) does three things with the service-role key:

1. `auth.admin.createUser({ email, email_confirm: true })`. No email is sent.
2. Adds the person to the right spaces (see Decision 3), for example "household".
3. Prints a message for the owner to send: "Open daybook.example, add it to your home screen, type your email and the code we send you."

The person then signs in with an OTP like anyone else. One sign-in flow, no link, no invite template.

**Option 3: invite codes typed into the app.** The app would need a public "redeem a code" endpoint that creates accounts. That reopens sign-up and adds code to get wrong. Overkill for 10 people.

A variation of Option 2 is an `invites` table (email, space, role) with a trigger on `auth.users` that turns invites into memberships when the user is created. That keeps the script to "insert an invite, create the user", but it's one more moving part. Start with the plain script.

**Hands-off level:** the owner says "invite Sam to the playgroup". Claude Code runs `npm run invite -- --email sam@… --space playgroup` against production, or triggers `gh workflow run invite.yml` so the service-role key stays in GitHub secrets. Mask the email in the Action logs. The owner then sends one message. Removing someone is the same script in reverse: remove memberships, and ban or delete the user.

**Recommendation: Option 2.**

## Decision 3: who sees which module

### Options

**Option A: per-user ownership plus one-off share tables.** Workouts rows have `user_id`. The shopping list gets a `list_members` table. The judge gets a `playgroup_members` table. Each module invents its own sharing.

- Easy for M1. Gets messier with every shared module, and each module needs its own RLS, streams and tests written from scratch. Bad for the module template.

**Option B: spaces with memberships and module flags (recommended).** Every row of module data belongs to a **space**. A space is a group of people: a personal space for each user, a household for the owner and partner, and a playgroup. Members are listed per space, and each space lists the modules it has turned on.

- Medium effort up front, then every module uses the **same three patterns** (one RLS policy, one sync stream, one test file). The partner never sees workouts because they aren't a member of the owner's personal space. That one rule covers it.

**Option C: roles in the JWT** (a custom access token hook that adds "modules" or "spaces" claims, read by RLS and by PowerSync's `auth.parameter()`).

- Fast to check, but claims are stale until the next token refresh (up to an hour), and an offline device keeps old claims until it reconnects. The hook is also one more thing to deploy and test. Not worth it at 10 users. Maybe later for UI hints only.

### Sketch of the tables (Option B)

```sql
-- One per group of people who share data.
create table space (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('personal', 'household', 'playgroup')),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table space_member (
  space_id  uuid references space on delete cascade,
  user_id   uuid references auth.users on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  primary key (space_id, user_id)
);

-- Which modules a space has turned on: 'workouts', 'shopping', 'judge', 'reminders'.
create table space_module (
  space_id  uuid references space on delete cascade,
  module    text not null,
  primary key (space_id, module)
);

create table profile (           -- display names, Archidekt username for the judge
  id                 uuid primary key references auth.users on delete cascade,
  display_name       text not null,
  archidekt_username text
);

-- Every module table follows the template:
create table shopping_item (
  id          uuid primary key,             -- made on the device (brief 01)
  space_id    uuid not null references space,
  name        text not null,
  ticked      boolean not null default false,
  created_by  uuid not null default auth.uid(),
  updated_by  uuid not null default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz                    -- soft delete (brief 01)
);
```

Starting data for the four modules:

| Space | Members | Modules |
|---|---|---|
| Owner (personal) | owner | workouts, reminders |
| Household | owner, partner | shopping |
| Playgroup | owner, friends | judge |

Spaces, members and modules are only changed by the invite script (service role), never by the app. If we later want the owner to manage members from the app, that's a new feature with its own policies.

### Enforcement 1: Postgres RLS

Two helper functions in a `private` schema (not exposed by the API), `security definer` so they can read the membership tables without recursive RLS:

```sql
private.is_member(space uuid) returns boolean
  -- exists (select 1 from space_member where space_id = space and user_id = (select auth.uid()))

private.has_module(space uuid, mod text) returns boolean
  -- is_member(space) and exists (select 1 from space_module where space_id = space and module = mod)
```

Each module table gets the same policies:

```sql
alter table shopping_item enable row level security;

create policy "members read"   on shopping_item for select to authenticated
  using (private.has_module(space_id, 'shopping'));
create policy "members insert" on shopping_item for insert to authenticated
  with check (private.has_module(space_id, 'shopping') and created_by = (select auth.uid()));
create policy "members update" on shopping_item for update to authenticated
  using (private.has_module(space_id, 'shopping'))
  with check (private.has_module(space_id, 'shopping') and updated_by = (select auth.uid()));
-- No delete policy: deletes are soft, an update of deleted_at.
```

The membership tables get read-only policies: a user can read their own `space_member` rows, the spaces they belong to, those spaces' modules, and the profiles of people who share a space with them. No insert, update or delete policies for `authenticated`.

This matters for brief 01's upload handler. **Uploads must go to Supabase with the user's own token** (supabase-js on the client, as in PowerSync's Supabase guide), so RLS checks every write. If uploads ever go through a server function, it must use the user's token, never the service-role key, or the write rules are bypassed.

rogy-tracker's policies were all `to authenticated using (true)`: any signed-in user could read and write everything. That was fine for one shared team, but it's exactly the mistake to avoid here, and it's what the tests below are for.

### Enforcement 2: PowerSync sync streams

PowerSync now has **Sync Streams**, which are generally available. The older **Sync Rules** are "legacy" and will be phased out. Brief 01 says "sync rules"; we should use streams from the start. Streams are written in `sync-config.yaml`, kept in git and deployed with the PowerSync CLI.

Example for the shopping list and the membership data the UI needs:

```yaml
config:
  edition: 3

streams:
  # What I belong to, so the app can show my modules offline.
  my_memberships:
    auto_subscribe: true
    query: SELECT * FROM space_member WHERE user_id = auth.user_id()

  my_spaces:
    auto_subscribe: true
    query: |
      SELECT * FROM space
      WHERE id IN (SELECT space_id FROM space_member WHERE user_id = auth.user_id())

  my_space_modules:
    auto_subscribe: true
    query: |
      SELECT * FROM space_module
      WHERE space_id IN (SELECT space_id FROM space_member WHERE user_id = auth.user_id())

  # The shared shopping list: every item in a space I'm a member of.
  shopping_items:
    auto_subscribe: true
    query: |
      SELECT * FROM shopping_item
      WHERE space_id IN (SELECT space_id FROM space_member WHERE user_id = auth.user_id())
```

Workouts and reminders use the same stream shape with their own table names. Since workouts rows only ever live in the owner's personal space, the partner's device never receives them.

Two simplifications, on purpose:

- **Streams check membership; RLS checks the module too.** The insert policy stops a shopping item being written into a space without the shopping module, so in practice rows only exist where they belong. Checking the module again in the stream would need a second subquery, and I couldn't confirm from the docs that the combination is supported. The cost: turning a module off for a space wouldn't remove its existing rows from devices. That's rare enough to handle by hand.
- **Profiles of people I share a space with** need a nested subquery (`profile.id IN (SELECT user_id FROM space_member WHERE space_id IN (SELECT space_id FROM space_member WHERE user_id = auth.user_id()))`). The docs say subqueries can be nested, but the spike should run it through `powersync validate`.

Removing someone from the household removes the shopping rows from their device the next time it syncs.

### Enforcement 3: the UI

- Each module declares its id in a module registry in the code (part of the module template), for example `{ id: 'shopping', title: 'Shopping', routes, … }`.
- The home screen and navigation show a module only if a **local** query finds it: `select distinct module from space_module join space_member using (space_id) where user_id = :me`. This runs against local SQLite, so it works offline.
- Module routes check the same thing and show "not available" instead of a blank screen.
- When a module is shared (shopping, judge), its screens pick the space. With one household and one playgroup, that's automatic.

### Recommendation

**Option B: spaces, memberships and module flags,** enforced by RLS (reads and writes), sync streams (what reaches each device) and the UI (what's shown). It's a little more work for M1 than plain `user_id` columns, but it's the pattern every later module copies, and M2 then needs no new access model.

## Decision 4: testing access rules

### RLS: pgTAP via `supabase test db`

Tests live in `supabase/tests/database/*.sql`, each wrapped in `begin; … rollback;`. Inside a test we switch to the `authenticated` role and set the JWT claims to a test user, then check what that user can see and do. The community [`supabase_test_helpers`](https://github.com/usebasejump/supabase-test-helpers) package (from Basejump) wraps this as `tests.create_supabase_user('partner')`, `tests.authenticate_as('partner')` and `tests.rls_enabled('public')`. That's from memory, so check it's still maintained. If not, the same thing is about 30 lines of our own SQL (`set local role authenticated; set local request.jwt.claims = '{"sub": "…"}'`).

A shared fixture creates owner, partner, friend and stranger, with the three spaces above. Then:

| Test | Expect |
|---|---|
| Every table in `public` has RLS on | pass (catches a forgotten `enable row level security`) |
| Partner selects from workout tables | 0 rows |
| Partner inserts a workout row into the owner's personal space | error |
| Partner selects shopping items | sees the household's items |
| Friend selects shopping items | 0 rows |
| Friend can use the judge's tables, partner can't | as stated |
| Stranger (signed in, no spaces) | 0 rows everywhere |
| Anyone writes a shopping item into a space without the shopping module | error |
| `updated_by` set to someone else | error |
| `authenticated` inserts into `space_member` | error (nobody can add themselves to a space) |

The module template includes a test file with the standard cases, so a new module starts with its access tests already written. These run in the CI checks brief 01 already plans, so a pull request that leaks workouts to the partner fails before merge.

### Sync streams

There's no pgTAP for PowerSync. Options:

| Option | Ease | Solidity |
|---|---|---|
| `powersync validate` (or `powersync deploy --dry-run`) in CI | Easy. One CLI step, pinned to a version. | Catches syntax and schema mistakes, not "the partner gets workouts". |
| Mirror test in pgTAP: run each stream's `WHERE` clause as plain SQL for each test user and assert the row counts | Easy-ish. | Hacky: it tests a copy of the query, which can drift from the YAML. A small script could generate it from the YAML. |
| End-to-end: self-hosted PowerSync in Docker in CI, connect as each test user with the Node SDK, list what arrives | Hard. | Solid. It tests the real thing. |

**Recommendation:** `powersync validate` in CI from M1, and the end-to-end test before M2, when the partner's data is first at stake. Keep the streams deliberately boring (one membership subquery each), so the RLS tests and the stream shape stay obviously in step.

## Decision 5: the judge's server calls

The judge calls Claude Haiku from a **Supabase Edge Function**, so the Anthropic key never reaches the phone. The judge needs a connection anyway, so it's an online-only feature. Its screen should say so when offline instead of queuing questions.

**Checking the user.** Keep `verify_jwt = true` (the default), so the platform rejects calls without a valid user token before our code runs. Supabase's current docs show a `withSupabase({ auth: 'user' })` helper that gives the function the caller's claims and a client that runs **as the user**, so RLS applies. The function then checks `private.has_module(playgroup, 'judge')` through that client. Never use the service-role client for user data in the function. (Supabase has been changing how functions check tokens since its new signing keys arrived, and older guides use `getUser()` or `getClaims()` instead. Follow whatever the docs say at build time.)

**Limiting use.** Supabase suggests Upstash Redis for rate limiting, but at 10 users Postgres is enough and adds no service:

- An `ai_usage` table: `(user_id, day, requests, input_tokens, output_tokens)`.
- A `security definer` function `private.consume_ai_quota(user, max_per_day)` that adds one to today's row and refuses if it's over the limit, atomically (`insert … on conflict do update … returning`).
- After the call, record the tokens Claude reports, so a monthly total is visible.
- Limits: a per-user daily cap (say 30 questions, tune later) and a global monthly cap. Also set a **monthly spend limit in the Anthropic Console** as the final backstop.

This sits behind the provider interface the plan asks for: the function calls `JudgeProvider.ask()`, and the quota check sits outside the provider, so swapping models doesn't touch it.

**Archidekt.** Public decks can be read by username without signing in to Archidekt (from memory; check during M3). Store each person's Archidekt username on `profile`. The judge reads decks for members of the playgroup only.

## Recommendation, in short

1. **Sign in with emailed 6-digit codes** (Supabase email OTP, `shouldCreateUser: false`). No magic links, because they open in the browser instead of the installed app. Passkeys later as an extra.
2. **Send email through Resend** on a domain we own. The built-in sender can't email the partner or friends.
3. **Invite only:** sign-up off in `config.toml` (pushed by CLI), and a script (run by Claude Code or a GitHub Action) that pre-creates the user and adds them to spaces. No invite links.
4. **Access by spaces:** personal, household and playgroup spaces with members and module flags. Every module table has a `space_id`. RLS checks membership and module, sync streams check membership, and the UI hides modules using local data.
5. **Offline sessions:** the app trusts the stored session at start-up, never needs the network to open, and signs out only when the auth server rejects the refresh token.
6. **Tests:** pgTAP access tests for every module from day one. `powersync validate` in CI now, and an end-to-end sync test before M2.
7. **Judge:** an Edge Function that runs as the user, checks the playgroup, and counts usage in a Postgres table, with an Anthropic spend limit behind it.

## Fit with brief 01

No real conflicts. Points to note:

- **Supabase Auth does answer brief 03**, but the built-in email sender can't be used, so we need a custom SMTP provider and probably a domain. Brief 01 didn't mention this.
- **Sync Rules are now legacy.** Use Sync Streams, which are generally available. Brief 01's wording ("sync rules") should be read as "sync streams".
- **Uploads must use the user's token** so RLS checks every write. Brief 01's upload handler must not go through the service-role key.
- **Auth state is client-side.** rogy-tracker's cookie-based, server-side auth check doesn't work offline. That's a note for brief 02 more than for brief 01.

## Open questions

- ~~Do we own a domain?~~ Decided: one will be bought (issue #3). Original note: a domain for sending email (and maybe hosting)? If not, is about £10 a year acceptable, or should we try a sender that works without a domain?
- **supabase-js offline behaviour:** does it keep the stored session when a refresh fails for lack of signal, in the installed PWA, after days offline? The spike should test: sign in, go to airplane mode, wait past the token's expiry, kill the app, reopen, log a workout, turn the signal back on, and check it syncs without a new sign-in.
- **Sign-up off plus admin-created users:** confirm on a real project that unknown emails get an error and pre-created users can sign in with a code. There's no official doc for this, only a CLI pull request and community guides.
- **Nested subqueries in streams:** check the profile stream (and, if wanted, a module check in streams) with `powersync validate`.
- **Google sign-in in the installed PWA:** only worth testing if email codes cause trouble.
- **Passkeys:** which plans include them, and do they work in a Chrome-installed PWA on Android? Revisit when they leave beta.
- **Edge Function auth:** the current docs show `withSupabase`. Confirm the recommended pattern with the new signing keys when M3 starts.
- **Does the partner want workouts too?** The model already allows it (they'd get their own personal space with the workouts module). The plan says owner only, so leave it off unless asked.
- **Lost phone:** sessions never expire on the free plan. Revoking means banning or deleting the user and inviting again, and the data already on the phone stays there. That's acceptable at this scale, but worth knowing.

## Build notes

Pieces of work, roughly in order, so the build can be split up:

1. **Auth config in git:** `enable_signup = false`, OTP length and expiry, a code-only email template, Resend SMTP settings (secrets in env), pushed to hosted projects by the CLI in the deploy workflow.
2. **Email sender:** Resend account, domain DNS records (SPF, DKIM, DMARC), SMTP secrets in GitHub. Needs the owner once.
3. **Access schema migration:** `space`, `space_member`, `space_module`, `profile`, the `private` helper functions, and their read-only policies.
4. **pgTAP fixture and access tests:** the four test users and three spaces, the "RLS on everywhere" test, and the membership-table tests.
5. **Invite script:** create user, add memberships, print the message to send. Plus a "remove" mode. Optionally a `workflow_dispatch` Action that runs it.
6. **Sign-in screen:** email, then code. Errors for unknown email and wrong or expired code. 48 px targets.
7. **Session handling:** start-up from the stored session, the "only sign out on a real rejection" rule, the PowerSync connector's credentials and `invalidateCredentials` wiring, and the warning before sign-out when uploads are pending.
8. **Base sync streams:** memberships, spaces, space modules, profiles. `powersync validate` in CI.
9. **Module registry and UI gating:** local query for the user's modules, navigation, and route guards.
10. **Module template:** table columns (`space_id`, `created_by`, `updated_by`, `updated_at`, `deleted_at`), the three policies, the stream entry and the standard test file. Used first by Workouts (M1).
11. **Before M2:** the end-to-end sync access test (self-hosted PowerSync in CI, connect as each test user).
12. **M3:** `ai_usage` table and quota function, the judge Edge Function running as the user, Anthropic spend limit, Archidekt usernames on profiles.
13. **Later:** passkeys as an optional extra.

## Sources (checked 21 December 2026)

- Supabase: [custom SMTP and built-in email limits](https://supabase.com/docs/guides/auth/auth-smtp), [user sessions](https://supabase.com/docs/guides/auth/sessions), [passwordless email (magic link and OTP)](https://supabase.com/docs/guides/auth/auth-email-passwordless), [passkeys](https://supabase.com/docs/guides/auth/passkeys) and the [passkeys beta changelog](https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta), [`inviteUserByEmail`](https://supabase.com/docs/reference/javascript/v1/auth-admin-inviteuserbyemail), [before-user-created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook), [Edge Functions auth](https://supabase.com/docs/guides/functions/auth), [Edge Functions rate limiting](https://supabase.com/docs/guides/functions/examples/rate-limiting), [database testing](https://supabase.com/docs/guides/database/testing) and [pgTAP RLS testing](https://supabase.com/docs/guides/database/extensions/pgtap#testing-rls-policies), [pricing](https://supabase.com/pricing).
- Invite-only with sign-up off: [Supabase CLI pull request #4469](https://github.com/supabase/cli/pull/4469) and [GuardLayer: inviting users](https://www.guardlayer.io/blog/supabase-invite-user). These are community and pull-request sources, not official docs.
- PowerSync: [Supabase Auth setup](https://docs.powersync.com/installation/authentication-setup/supabase-auth), [Sync Streams overview](https://docs.powersync.com/sync/streams/overview), [writing stream queries](https://docs.powersync.com/sync/streams/queries), [stream parameters](https://docs.powersync.com/sync/streams/parameters), [migrating from Sync Rules](https://docs.powersync.com/sync/streams/migration), [CLI](https://docs.powersync.com/tools/cli), [JS web SDK](https://docs.powersync.com/client-sdks/reference/javascript-web.md).
- Session handling after errors: [supabase-swift issue #712](https://github.com/supabase/supabase-swift/issues/712), [supabase-flutter issue #906](https://www.github.com/supabase/supabase-flutter/issues/906), [supabase-js issue #1401](https://github.com/supabase/supabase-js/issues/1401). These cover other SDKs or edge cases, not supabase-js offline behaviour directly.
- Magic links and installed PWAs: [Laracasts thread](https://laracasts.com/discuss/replies/973343), [Chrome: navigation management into installed PWAs](https://developer.chrome.com/docs/capabilities/pwa-navigation-management) (covers desktop only, not Android).
- [Resend pricing](https://resend.com/pricing).
- **From memory, not checked today:** how Chrome-installed PWAs on Android handle links and OAuth redirects, the `supabase_test_helpers` package's function names and upkeep, Edge Function free-tier invocation limits, Archidekt's public deck API, and domain prices.
- **Where sources disagree or are thin:** the Supabase pricing page lists custom SMTP as included on Free in one place and as a limit in another. The passkey docs say "experimental" while the Flutter docs say "beta". No official Supabase doc confirms that admin-created users can sign in while sign-up is off.
