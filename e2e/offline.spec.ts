import { expect, test } from '@playwright/test';
import {
  addAttempt,
  attemptsInPostgres,
  createUser,
  type HookWindow,
  isConnected,
  powersyncNetwork,
  signInContext,
  waitForFirstSync,
} from './helpers';

test.afterEach(() => powersyncNetwork.restore());

test('attempts made offline reach Postgres once back online', async ({
  page,
  context,
  browserName,
}) => {
  const user = await createUser();
  await signInContext(context, user, browserName);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Add an attempt' })).toBeVisible();
  await waitForFirstSync(page);

  const vfs = await page.evaluate(() => (window as HookWindow).__daybook!.vfs);
  test.info().annotations.push({ type: 'vfs', description: vfs });
  expect(vfs).not.toMatch(/memory/i);

  // 1. Online: add an attempt; it appears locally and lands in Postgres.
  await addAttempt(page, { exercise: 'Lat pulldown', weight: '45', reps: '10' });
  await expect(page.getByTestId('attempt')).toHaveCount(1);
  await expect.poll(() => attemptsInPostgres(user.id)).toBe(1);
  await expect(page.getByTestId('pending')).toHaveAttribute('data-count', '0');

  // 2. Let the service worker take control so the app shell can reload offline.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await waitForFirstSync(page);
  await expect(page.getByTestId('attempt')).toHaveCount(1);

  // 3. Go offline. FINDING: does setOffline alone cut PowerSync's connection?
  await context.setOffline(true);
  let cutBySetOffline = true;
  try {
    await expect.poll(() => isConnected(page), { timeout: 15_000 }).toBe(false);
  } catch {
    cutBySetOffline = false;
  }
  console.log(`[${browserName}] setOffline(true) cut PowerSync's connection: ${cutBySetOffline}`);
  test.info().annotations.push({
    type: 'setOffline cuts PowerSync connection',
    description: String(cutBySetOffline),
  });
  // It may not (Chromium), so also cut PowerSync's path through the proxy, and assert that
  // PowerSync really reports disconnected before testing offline behaviour.
  await powersyncNetwork.cut();
  await expect.poll(() => isConnected(page), { timeout: 30_000 }).toBe(false);
  await expect(page.getByTestId('connection')).toHaveText('Offline');

  // 4. Add an attempt while offline: shows locally, queued, not in Postgres.
  await addAttempt(page, { exercise: 'Lat pulldown', weight: '42.5', reps: '8' });
  await expect(page.getByTestId('attempt')).toHaveCount(2);
  await expect(page.getByTestId('pending')).toHaveAttribute('data-count', '1');
  await page.waitForTimeout(3_000); // negative check: give any leak time to upload
  expect(await attemptsInPostgres(user.id), 'must not reach Postgres while offline').toBe(1);

  // 5. Reload while offline: the shell comes from the service worker, data from SQLite.
  await page.reload();
  await expect(page.getByTestId('attempt')).toHaveCount(2);
  await expect(page.getByTestId('pending')).toHaveAttribute('data-count', '1');

  // 6. Back online: both rows end up in Postgres, the queue empties, PowerSync reconnects.
  await context.setOffline(false);
  await powersyncNetwork.restore();
  await expect.poll(() => attemptsInPostgres(user.id), { timeout: 60_000 }).toBe(2);
  await expect(page.getByTestId('pending')).toHaveAttribute('data-count', '0');
  await expect.poll(() => isConnected(page), { timeout: 30_000 }).toBe(true);
  await expect(page.getByTestId('connection')).toHaveText('Synced');
});
