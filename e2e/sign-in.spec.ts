import { expect, test } from '@playwright/test';
import { admin, anon, codeFromMailpit, createUser } from './helpers';

test('invited user signs in with an emailed code', async ({ page }) => {
  const user = await createUser();
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByLabel('Email').fill(user.email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  const code = await codeFromMailpit(user.email);

  await page.getByLabel(/Code sent to/).fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible(); // wrong code is refused

  await page.getByLabel(/Code sent to/).fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Add an attempt' })).toBeVisible();
  await expect(page.getByTestId('sync-status')).toBeVisible();
});

test('unknown email cannot sign in or sign up from the screen', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(`stranger+${Date.now()}@daybook.test`);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel(/Code sent to/)).toHaveCount(0);
});

test.describe('invite-only server config (no browser)', () => {
  test('admin-created user gets an OTP while sign-up is off', async () => {
    const user = await createUser();
    const client = anon();
    const { error } = await client.auth.signInWithOtp({
      email: user.email,
      options: { shouldCreateUser: false },
    });
    expect(error).toBeNull();
    const { data, error: verifyError } = await client.auth.verifyOtp({
      email: user.email,
      token: await codeFromMailpit(user.email),
      type: 'email',
    });
    expect(verifyError).toBeNull();
    expect(data.session?.user.id).toBe(user.id);
  });

  test('server refuses to create an account even if the client asks it to', async () => {
    const email = `nobody+${Date.now()}@daybook.test`;
    const { error } = await anon().auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    expect(error, 'sign-up must be disabled server-side').not.toBeNull();
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    expect(data.users.some((u) => u.email === email)).toBe(false);
  });
});
