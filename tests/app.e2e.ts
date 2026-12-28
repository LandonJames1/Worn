import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('');
  await page.getByLabel('Email').fill(process.env.WORN_EMAIL!);
  await page.getByLabel('Password').fill(process.env.WORN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeVisible();
  await expect(page.getByText('Storage used')).toBeVisible();
}
const tiles = (page: Page) => page.getByRole('button', { name: /^Item with/ });

// Large phone-sized photos, each a different color.
async function photos(page: Page, n: number) {
  const out: { name: string; mimeType: string; buffer: Buffer }[] = [];
  for (let i = 0; i < n; i++) {
    const data = await page.evaluate(async (hue) => {
      const c = document.createElement('canvas');
      c.width = 3024; c.height = 4032;
      const x = c.getContext('2d')!;
      x.fillStyle = `hsl(${hue} 70% 50%)`; x.fillRect(0, 0, 3024, 4032);
      x.fillStyle = '#fff'; x.fillRect(200, 200, 500, 500);
      return c.toDataURL('image/jpeg', 0.8).split(',')[1];
    }, i * 36);
    out.push({ name: `photo${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') });
  }
  return out;
}

test('sign in, upload 10, reopen, group two, split, sign out', async ({ page, context }) => {
  await signIn(page);
  const start = await tiles(page).count();
  await page.locator('input[type=file]').setInputFiles(await photos(page, 10));
  await expect(page.getByText('10 of 10 photos uploaded.')).toBeVisible({ timeout: 30_000 });
  await expect(tiles(page)).toHaveCount(start + 10);

  // Close and reopen: still signed in, photos still there.
  await page.close();
  const again = await context.newPage();
  await again.goto('');
  await expect(tiles(again)).toHaveCount(start + 10);
  await expect.poll(() => tiles(again).nth(0).locator('img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]))
    .toEqual([360, 480]);

  await again.getByRole('button', { name: 'Select' }).click();
  await tiles(again).nth(0).click();
  await tiles(again).nth(1).click();
  await again.getByRole('button', { name: 'Same item (2)' }).click();
  await expect(tiles(again)).toHaveCount(start + 9);
  await again.getByRole('button', { name: 'Cancel' }).click();
  await again.getByRole('button', { name: 'Item with 2 photos' }).first().click();
  await expect(again.getByRole('heading', { name: '2 photos' })).toBeVisible();

  await again.reload();
  await expect(again.getByRole('heading', { name: '2 photos' })).toBeVisible();
  await again.getByRole('button', { name: 'Open photo' }).first().click();
  await expect.poll(() => again.locator('.full img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]))
    .toEqual([1536, 2048]);
  await again.getByRole('button', { name: 'Close photo' }).click();
  await again.getByRole('button', { name: 'Split out' }).first().click();
  await expect(again.getByRole('heading', { name: '1 photo' })).toBeVisible();
  await again.getByRole('link', { name: 'Back to closet' }).click();
  await expect(tiles(again)).toHaveCount(start + 10);

  await again.getByRole('button', { name: 'Sign out' }).click();
  await expect(again.getByLabel('Password')).toBeVisible();
  expect(await again.evaluate(() => caches.keys().then((k) => k.filter((x) => x.startsWith('worn-photos'))))).toEqual([]);
});

test('delete asks first, then removes a photo or several items', async ({ page }) => {
  await signIn(page);
  const start = await tiles(page).count();
  await page.locator('input[type=file]').setInputFiles(await photos(page, 3));
  await expect(tiles(page)).toHaveCount(start + 3);

  await page.getByRole('button', { name: 'Select' }).click();
  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Delete (2)' }).click();
  await expect(tiles(page)).toHaveCount(start + 3);
  page.once('dialog', (d) => { expect(d.message()).toContain('Delete 2 items (2 photos)?'); void d.accept(); });
  await page.getByRole('button', { name: 'Delete (2)' }).click();
  await expect(tiles(page)).toHaveCount(start + 1);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await tiles(page).nth(0).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(start);
});

test('a failed photo can be retried without redoing the rest', async ({ browser }) => {
  // The service worker hides requests from page.route, so it is off for this test only.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page);
  const start = await tiles(page).count();
  let broken = true;
  let puts = 0;
  await page.route(/storage\..*\/full\//, (r) => {
    if (r.request().method() === 'PUT') {
      puts++;
      if (broken) { broken = false; return r.abort(); }
    }
    return r.continue();
  });
  await page.locator('input[type=file]').setInputFiles(await photos(page, 3));
  await page.getByRole('button', { name: 'Retry 1 failed' }).click();
  await expect(page.getByText('3 of 3 photos uploaded.')).toBeVisible();
  await expect(tiles(page)).toHaveCount(start + 3);
  expect(puts).toBe(4);
  await context.close();
});

test('wrong password shows a clear message', async ({ page }) => {
  await page.goto('');
  await page.getByLabel('Email').fill(process.env.WORN_EMAIL!);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
});
