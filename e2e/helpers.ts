import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

process.loadEnvFile('.env.test.local');

/** What the test build exposes on `window.__cairn` (see src/main.tsx). */
type CairnHook = {
  vfs: string;
  db: { currentStatus: { connected: boolean; hasSynced?: boolean } };
};
export type HookWindow = Window & { __cairn?: CairnHook };

const url = process.env.VITE_SUPABASE_URL!;
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!;
export const MAILPIT_URL = process.env.MAILPIT_URL!;
export const STORAGE_KEY = 'cairn-auth'; // keep in step with src/core/auth/supabase.ts

const noPersist = { auth: { persistSession: false, autoRefreshToken: false } };

/** Service-role client: test setup and "is it really in Postgres?" checks only. */
export const admin: SupabaseClient = createClient(url, process.env.SUPABASE_SECRET_KEY!, noPersist);
export const anon = (): SupabaseClient => createClient(url, publishableKey, noPersist);

export interface TestUser {
  id: string;
  email: string;
}

/**
 * A fresh admin-created user (sign-up is off, as for a real invite). Unique per test. The
 * database gives them a personal space (id = user id); `modules` turns modules on for it, as
 * the invite script will.
 */
export async function createUser({
  modules = ['workouts'],
}: { modules?: string[] } = {}): Promise<TestUser> {
  const email = `e2e+${randomUUID().slice(0, 8)}@cairn.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  if (modules.length > 0) {
    const { error: moduleError } = await admin
      .from('space_module')
      .insert(modules.map((module) => ({ space_id: id, module })));
    if (moduleError) throw moduleError;
  }
  return { id, email };
}

/** Real session without sending email: the admin API makes the code, then we verify it. */
export async function sessionFor(user: TestUser): Promise<Session> {
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: user.email,
  });
  if (error) throw error;
  const { data, error: verifyError } = await anon().auth.verifyOtp({
    email: user.email,
    token: link.properties.email_otp,
    type: 'email',
  });
  if (verifyError || !data.session) throw verifyError ?? new Error('no session');
  return data.session;
}

/** Put the session in localStorage before the app loads. One fresh session per test: refresh tokens are single-use. */
export async function signInContext(context: BrowserContext, user: TestUser, browserName: string) {
  const session = await sessionFor(user);
  // Playwright's WebKit cannot open OPFS databases (both OPFS VFSes fail with "UnknownError"),
  // so WebKit runs on the IndexedDB VFS. Real Safari/iOS storage is NOT proven by this.
  if (browserName === 'webkit') {
    await context.addInitScript(() => localStorage.setItem('cairn:test-vfs', 'IDBBatchAtomicVFS'));
  }
  await context.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key!)) localStorage.setItem(key!, value!);
    },
    [STORAGE_KEY, JSON.stringify(session)],
  );
}

export async function attemptsInPostgres(userId: string): Promise<number> {
  const { count, error } = await admin
    .from('workout_attempt')
    .select('id', { count: 'exact', head: true })
    .eq('space_id', userId); // the personal space has the user's id
  if (error) throw error;
  return count ?? 0;
}

/** PowerSync's own view of the connection, read through the test-build hook. */
export const isConnected = (page: Page) =>
  page.evaluate(() => (window as HookWindow).__cairn!.db.currentStatus.connected);

export const waitForFirstSync = (page: Page) =>
  page.waitForFunction(() => {
    const s = (window as HookWindow).__cairn?.db.currentStatus;
    return s?.connected && s?.hasSynced;
  });

export async function addAttempt(
  page: Page,
  a: { exercise: string; weight: string; reps: string },
) {
  await page.getByLabel('Exercise').fill(a.exercise);
  await page.getByLabel('Weight (kg)').fill(a.weight);
  await page.getByLabel('Reps').fill(a.reps);
  await page.getByRole('button', { name: 'Add attempt' }).click();
}

/** The latest sign-in code Mailpit received for an address. */
export async function codeFromMailpit(email: string): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(
      async () => {
        const list = await (
          await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
        ).json();
        const id = list.messages?.[0]?.ID;
        if (!id) return false;
        const message = await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json();
        code = /\b(\d{6})\b/.exec(message.Text ?? '')?.[1];
        return Boolean(code);
      },
      { message: `sign-in email for ${email}` },
    )
    .toBe(true);
  return code!;
}

/** Cut or restore PowerSync's network path (see e2e/network-proxy.mjs). */
export const powersyncNetwork = {
  cut: () => fetch('http://127.0.0.1:8091/cut'),
  restore: () => fetch('http://127.0.0.1:8091/restore'),
};
