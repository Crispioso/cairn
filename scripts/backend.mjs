#!/usr/bin/env node
// Start or stop the whole local backend: Supabase (cut-down) + self-hosted PowerSync.
//   npm run backend:start   npm run backend:stop
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB_CONTAINER = 'supabase_db_daybook';
// Only what the app talks to (brief 10): Postgres, Auth, the gateway, PostgREST, Mailpit.
const EXCLUDE =
  'realtime,studio,postgres-meta,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor';
const POWERSYNC_URL = 'http://127.0.0.1:8080';

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
  if (result.status !== 0) {
    console.error(`\n✖ ${cmd} ${args.join(' ')} failed (exit ${result.status})`);
    process.exit(result.status ?? 1);
  }
  return result;
}

function parseEnv(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

async function waitFor(url, label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.error(`✖ ${label} was not ready after ${timeoutMs / 1000}s (${url})`);
  process.exit(1);
}

async function start() {
  const t0 = Date.now();
  const lap = (what) =>
    console.log(`\n✔ ${what} (${((Date.now() - t0) / 1000).toFixed(1)}s since start)`);

  run('npx', ['supabase', 'start', '-x', EXCLUDE]);
  lap('Supabase is up');

  // Local-only roles and the PowerSync storage database (never a migration).
  run(
    'docker',
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
    {
      input: readFileSync(join(root, 'powersync/local-setup.sql')),
      stdio: ['pipe', 'inherit', 'inherit'],
    },
  );
  run('docker', [
    'compose',
    '-f',
    'powersync/docker-compose.yml',
    'up',
    '-d',
    '--wait-timeout',
    '60',
  ]);
  await waitFor(`${POWERSYNC_URL}/probes/readiness`, 'PowerSync');
  lap('PowerSync is up');

  const status = spawnSync('npx', ['supabase', 'status', '-o', 'env'], {
    cwd: root,
    encoding: 'utf8',
  });
  const env = parseEnv(status.stdout);
  if (!env.API_URL || !env.PUBLISHABLE_KEY) {
    console.error('✖ Could not read Supabase status:\n' + status.stdout + status.stderr);
    process.exit(1);
  }
  // .env.local is gitignored. Local keys are public defaults, but keep them out of commits anyway.
  const vars = [
    `VITE_SUPABASE_URL=${env.API_URL}`,
    `VITE_SUPABASE_PUBLISHABLE_KEY=${env.PUBLISHABLE_KEY}`,
    `VITE_POWERSYNC_URL=${POWERSYNC_URL}`,
    // Not VITE_-prefixed, so never bundled into the app: used by e2e tests and scripts only.
    `SUPABASE_SECRET_KEY=${env.SECRET_KEY}`,
    `SUPABASE_DB_URL=${env.DB_URL}`,
    `MAILPIT_URL=${env.MAILPIT_URL}`,
    '',
  ].join('\n');
  writeFileSync(join(root, '.env.local'), vars);
  // Test builds talk to PowerSync through e2e/network-proxy.mjs, which tests can switch off.
  writeFileSync(
    join(root, '.env.test.local'),
    vars.replace(`VITE_POWERSYNC_URL=${POWERSYNC_URL}`, 'VITE_POWERSYNC_URL=http://127.0.0.1:8090'),
  );
  lap('Backend ready. Wrote .env.local and .env.test.local');
}

function stop({ wipe = false } = {}) {
  spawnSync('docker', ['compose', '-f', 'powersync/docker-compose.yml', 'down'], {
    cwd: root,
    stdio: 'inherit',
  });
  run('npx', ['supabase', 'stop', ...(wipe ? ['--no-backup'] : [])]);
}

const command = process.argv[2];
if (command === 'start') await start();
else if (command === 'stop') stop();
else if (command === 'reset') {
  // Throw the local database away (and re-run migrations and the seed on the next start).
  stop({ wipe: true });
  await start();
} else {
  console.error('Usage: node scripts/backend.mjs <start|stop|reset>');
  process.exit(2);
}
