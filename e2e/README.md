# End-to-end tests

Run against the local stack: `npm run backend:start`, then `npm run e2e`.

- Playwright builds a **test bundle** (`vite build --mode test`, into `dist-test/`) and serves
  it with `vite preview`, so the real service worker runs. Only test builds expose
  `window.__cairn` (the database, the VFS in use).
- Users are made with the admin API and signed in by injecting a session (`helpers.ts`), with
  no real email. `sign-in.spec.ts` covers the real code-by-email flow through Mailpit.
- PowerSync is reached through `network-proxy.mjs` (port 8090), a TCP proxy the tests can cut.

## In CI

Every PR runs `.github/workflows/ci.yml`: each browser gets its own runner and backend. The
`database` job runs the pgTAP tests in `supabase/tests/`. If an e2e job fails, download its
`playwright-report-<browser>` artifact and open it with `npx playwright show-report <folder>`.

## What the tests can and can't prove

- **`context.setOffline(true)` does not cut PowerSync's connection** in Chromium or WebKit
  (checked by reading `db.currentStatus.connected`, which stays `true`). The page's own
  requests go offline, so uploads fail and queue, but the sync stream stays up. So the offline
  spec also cuts the proxy and asserts PowerSync reports disconnected. This is the fallback
  brief 10 describes.
- **Playwright's WebKit can't open an OPFS database.** Both `SimpleOpfsVFS` and
  `OPFSCoopSyncVFS` fail with `UnknownError` in the DB worker, so the WebKit project forces the
  IndexedDB VFS (test builds only, via `localStorage['cairn:test-vfs']`). A pass in WebKit is
  not proof that real Safari or iOS storage works.
- Service worker cache inspection (`precache.spec.ts`) is Chromium only.
- The browser projects run one after the other because they share the proxy switch.
