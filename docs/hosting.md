# Hosting

Everything here is **production for now**. Staging comes in M1 (brief 02).

## What is where

| Piece | Where | Notes |
| --- | --- | --- |
| App (static files) | Cloudflare Worker `cairn`, assets only | https://cairn.loymtie.app (the old https://cairn.crispin-merriman.workers.dev also works during the move) |
| Database + auth | Supabase project `cairn`, ref `kejsrzywzcffrxsqoyge`, eu-west-1, Postgres 17, free plan | `https://kejsrzywzcffrxsqoyge.supabase.co` |
| Sync | PowerSync Cloud project `cairn` (`6b299ff90b06d6000728ad3c`), instance id `6b299ffafe1a03f6cc866782` (the dashboard's "Production" instance, renamed `cairn` by the deploy), region EU | https://6b299ffafe1a03f6cc866782.powersync.journeyapps.com |
| Replication role | Postgres role `powersync_role` (SELECT only, replication, bypassrls) | Password in a local secrets file, never in git |

Public values (Supabase URL, publishable key, PowerSync URL) live in `.env.production`. Nothing secret goes in the repo.

## Config in the repo

- `wrangler.jsonc`: the Worker (assets from `dist/`, SPA fallback). `public/_headers`: long cache on `/assets/*`, `no-cache` on `sw.js`, the HTML and the manifest.
- `supabase/config.toml`: local settings, plus `[remotes.production]` overrides for the hosted project.
- `powersync/cloud/`: PowerSync Cloud config (`service.yaml`; `sync-config.yaml` is a symlink to the shared `../sync-config.yaml`). `powersync/service.yaml` is the self-hosted LOCAL one.

## Deploying

Needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment for wrangler.

```sh
# 1. Database first
SUPABASE_ACCESS_TOKEN=... npx supabase db push --remote
POWERSYNC_DATABASE_PASSWORD=... PS_ADMIN_TOKEN=... npm run powersync:deploy   # sync config
# 2. Then the app
npm run deploy        # checks .env.production, builds, wrangler deploy
```

Order matters: schema and sync rules before the app. New tables need `grant select ... to powersync_role` (a default privilege already covers tables made by `postgres` in `public`) and a place in the `powersync` publication.

Check a deploy against production: `SUPABASE_ACCESS_TOKEN=... node scripts/verify-hosted.mjs` (makes and deletes a temporary user).

## Auth

- Sign-up is off; users are created with the admin API. The owner's account exists.
- `npm run supabase:auth:push` applies site URL, redirect allow-list, sign-up off and 6-digit codes. Rate limits are left at Supabase's defaults.
- **Sign-in email:** codes are sent through Resend from `login@mail.loymtie.app` (Supabase custom SMTP), using the code-only template in `supabase/templates/magic_link.html`. Apply changes with `SUPABASE_ACCESS_TOKEN=... RESEND_API_KEY=... npm run supabase:auth:push`. Resend's DNS records for `mail.loymtie.app` are on Cloudflare (added by Resend's Cloudflare auto-configure). For testing, `node scripts/issue-sign-in-code.mjs <email>` still prints a code without sending email, but it cancels any code already emailed.
- The built-in sender only delivers to organisation members.

## Manual steps so far

- Creating the PowerSync project in the dashboard (the CLI/API can't create projects). It came with two default instances, "Development" and "Production"; we use Production and left Development unused.
- Opening Workers & Pages in the Cloudflare dashboard once, to create the workers.dev subdomain.
