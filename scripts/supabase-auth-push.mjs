// Applies the hosted auth settings with the Management API: invite only, 6-digit email codes,
// the app's URLs, Resend as the email sender (custom SMTP) and the code-only email template.
// Needs SUPABASE_ACCESS_TOKEN and RESEND_API_KEY in the environment. Prints no secrets.
import { readFile } from 'node:fs/promises';

const ref = 'kejsrzywzcffrxsqoyge';
const siteUrl = process.env.SITE_URL ?? 'https://cairn.loymtie.app';
// The old workers.dev address stays allowed until every device has moved to the custom domain.
const allowList = [siteUrl, 'https://cairn.crispin-merriman.workers.dev'];

const token = process.env.SUPABASE_ACCESS_TOKEN;
const resendKey = process.env.RESEND_API_KEY;
if (!token || !resendKey) {
  console.error('Set SUPABASE_ACCESS_TOKEN and RESEND_API_KEY.');
  process.exit(1);
}

const template = await readFile(
  new URL('../supabase/templates/magic_link.html', import.meta.url),
  'utf8',
);

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
  method: 'PATCH',
  headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({
    disable_signup: true, // invite only
    site_url: siteUrl,
    uri_allow_list: allowList.join(','),
    mailer_otp_length: 6,
    mailer_autoconfirm: false,
    // Resend on mail.loymtie.app (brief 03). Unlocks the code-only template on the free plan.
    smtp_host: 'smtp.resend.com',
    smtp_port: '465',
    smtp_user: 'resend',
    smtp_pass: resendKey,
    smtp_admin_email: 'login@mail.loymtie.app',
    smtp_sender_name: 'Cairn',
    // Custom SMTP lifts the built-in 2-an-hour cap. 30 an hour is plenty for a handful of people.
    rate_limit_email_sent: 30,
    mailer_subjects_magic_link: 'Your Cairn sign-in code',
    mailer_templates_magic_link_content: template,
  }),
});
console.log(res.status, res.ok ? 'auth settings applied' : await res.text());
process.exit(res.ok ? 0 : 1);
