// Applies the hosted auth settings with the Management API, for as long as
// `supabase config push` is blocked by the email-template entitlement (free plan, built-in sender).
// Needs SUPABASE_ACCESS_TOKEN in the environment. Prints no secrets.
const ref = 'kejsrzywzcffrxsqoyge';
const siteUrl = process.env.SITE_URL ?? 'https://cairn.crispin-merriman.workers.dev';
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error('Set SUPABASE_ACCESS_TOKEN.');
  process.exit(1);
}
const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
  method: 'PATCH',
  headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({
    disable_signup: true, // invite only
    site_url: siteUrl,
    uri_allow_list: siteUrl,
    mailer_otp_length: 6,
    mailer_autoconfirm: false,
  }),
});
console.log(res.status, res.ok ? 'auth settings applied' : await res.text());
process.exit(res.ok ? 0 : 1);
