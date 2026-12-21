import { expect, test } from '@playwright/test';

// Service worker caches are only inspectable in Chromium (brief 10, "Known limits").
test.skip(({ browserName }) => browserName !== 'chromium', 'cache inspection is Chromium-only');

test('precache holds PowerSync wasm and worker files', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const urls = await page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    }
    return out;
  });
  const wasm = urls.filter((u) => u.endsWith('.wasm'));
  const worker = urls.filter((u) => /\/assets\/worker-.*\.js$/.test(u));
  console.log('precached wasm:', wasm, 'worker:', worker, 'total entries:', urls.length);
  expect(wasm.length).toBeGreaterThanOrEqual(4);
  expect(worker.length).toBeGreaterThanOrEqual(1);
  expect(urls).toContain('/index.html');
});
