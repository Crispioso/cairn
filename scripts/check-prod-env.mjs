// Refuses to deploy a production build that is missing its public settings.
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync(new URL('../.env.production', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_POWERSYNC_URL'].filter(
  (k) => !env[k],
);
if (missing.length) {
  console.error(`.env.production is missing: ${missing.join(', ')}`);
  process.exit(1);
}
if (/secret|service_role/i.test(env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
  console.error('VITE_SUPABASE_PUBLISHABLE_KEY looks like a secret key. Aborting.');
  process.exit(1);
}
