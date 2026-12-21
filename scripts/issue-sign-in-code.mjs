// Stopgap while production email cannot send a code (free plan, built-in sender, default
// link-only template): makes a one-time sign-in code for an existing user and prints it.
// The code works with the app's "enter code" screen and expires in an hour. Sends no email.
// Usage: SUPABASE_ACCESS_TOKEN=... node scripts/issue-sign-in-code.mjs user@example.com
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const email = process.argv[2];
if (!email || !process.env.SUPABASE_ACCESS_TOKEN) {
  console.error('Usage: SUPABASE_ACCESS_TOKEN=... node scripts/issue-sign-in-code.mjs <email>');
  process.exit(1);
}
const url = readFileSync(new URL('../.env.production', import.meta.url), 'utf8').match(
  /^VITE_SUPABASE_URL=(.+)$/m,
)[1];
const ref = new URL(url).hostname.split('.')[0];
const keys = await (
  await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` },
  })
).json();
const admin = createClient(url, keys.find((k) => k.type === 'secret').api_key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
if (error) throw error;
console.log(data.properties.email_otp);
