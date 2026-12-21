/* global document, caches */
// End-to-end check of the HOSTED app (Cloudflare + Supabase + PowerSync Cloud).
// Makes a temporary user, signs in by injecting its session, exercises the app, then deletes
// the user and its rows. Needs SUPABASE_ACCESS_TOKEN (to fetch the service key in memory).
// Usage: SUPABASE_ACCESS_TOKEN=... node scripts/verify-hosted.mjs [https://cairn.example.workers.dev]
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  readFileSync(new URL('../.env.production', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const APP = process.argv[2] ?? 'https://cairn.crispin-merriman.workers.dev';
const REF = new URL(env.VITE_SUPABASE_URL).hostname.split('.')[0];
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const keys = await (
  await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` },
  })
).json();
const secret = keys.find((k) => k.type === 'secret')?.api_key; // in memory only
const noPersist = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.VITE_SUPABASE_URL, secret, noPersist);
const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, noPersist);

const email = `verify+${randomUUID().slice(0, 8)}@example.test`;
const { data: created, error: createError } = await admin.auth.admin.createUser({
  email,
  email_confirm: true,
});
if (createError) throw createError;
const userId = created.user.id;
const inPostgres = async () =>
  (
    await admin
      .from('workout_attempt')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
  ).count;

let browser;
try {
  const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const { data: signedIn, error: verifyError } = await anon.auth.verifyOtp({
    email,
    token: link.properties.email_otp,
    type: 'email',
  });
  if (verifyError) throw verifyError;

  browser = await chromium.launch();
  const context = await browser.newContext();
  await context.addInitScript(
    ([k, v]) => localStorage.getItem(k) || localStorage.setItem(k, v),
    ['daybook-auth', JSON.stringify(signedIn.session)],
  );
  const page = await context.newPage();
  await page.goto(APP);
  if (process.env.DEBUG_BODY) console.log((await page.locator('body').innerText()).slice(0, 400));
  check(
    'app loads and shows the signed-in screen',
    await page
      .getByRole('heading', { name: 'Add an attempt' })
      .isVisible({ timeout: 20_000 })
      .catch(() => false),
  );

  check(
    'service worker active',
    await page
      .waitForFunction(
        async () => (await navigator.serviceWorker.ready).active?.state === 'activated',
        null,
        { timeout: 15_000 },
      )
      .then(
        () => true,
        () => false,
      ),
  );
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const n of await caches.keys())
      for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname);
    return out;
  });
  const wasm = cached.filter((u) => u.endsWith('.wasm'));
  check(
    'precache holds wasm files',
    wasm.length >= 4,
    `${wasm.length} wasm, ${cached.length} entries`,
  );
  check(
    'precache holds a worker chunk',
    cached.some((u) => /\/assets\/worker-.*\.js$/.test(u)),
  );

  if (!env.VITE_POWERSYNC_URL) {
    console.log('SKIP  sync checks: VITE_POWERSYNC_URL is empty in .env.production');
  } else {
    const synced = () => page.getByTestId('connection').textContent();
    await page.reload();
    await page
      .waitForFunction(
        () => document.querySelector('[data-testid=connection]')?.textContent === 'Synced',
        null,
        { timeout: 60_000 },
      )
      .catch(() => {});
    check('PowerSync connected and synced', (await synced()) === 'Synced', await synced());

    const add = async (w, r) => {
      await page.getByLabel('Exercise').fill('Verify press');
      await page.getByLabel('Weight (kg)').fill(w);
      await page.getByLabel('Reps').fill(r);
      await page.getByRole('button', { name: 'Add attempt' }).click();
    };
    await add('40', '10');
    const until = async (fn, ms = 30_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await fn()) return true;
        await new Promise((r) => setTimeout(r, 500));
      }
      return false;
    };
    check('online attempt reached Postgres', await until(async () => (await inPostgres()) === 1));

    // Offline: cut the page's network and abort PowerSync traffic (setOffline alone doesn't cut its stream).
    const psHost = new URL(env.VITE_POWERSYNC_URL).host;
    await page.route(
      (u) => u.host === psHost,
      (r) => r.abort(),
    );
    await context.setOffline(true);
    await page.reload().catch(() => {});
    await page.getByRole('heading', { name: 'Add an attempt' }).waitFor({ timeout: 20_000 });
    check('offline reload opens the app from the service worker', true);
    await add('37.5', '8');
    check('offline attempt shown locally', (await page.getByTestId('attempt').count()) === 2);
    await new Promise((r) => setTimeout(r, 3000));
    check('offline attempt not yet in Postgres', (await inPostgres()) === 1);
    await context.setOffline(false);
    await page.unroute((u) => u.host === psHost);
    check(
      'offline attempt synced after reconnect',
      await until(async () => (await inPostgres()) === 2, 90_000),
    );
  }
} finally {
  await browser?.close();
  await admin.from('workout_attempt').delete().eq('user_id', userId);
  const { error } = await admin.auth.admin.deleteUser(userId);
  const left = await inPostgres();
  console.log(
    `CLEANUP  user ${error ? 'NOT deleted: ' + error.message : 'deleted'}, rows left: ${left}`,
  );
}
process.exit(results.every(Boolean) ? 0 : 1);
