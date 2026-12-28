import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

async function signIn(page: Page) {
  await page.goto('');
  await page.getByLabel('Email').fill(process.env.WORN_EMAIL!);
  await page.getByLabel('Password').fill(process.env.WORN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Photo storage')).toBeVisible();
}
const tiles = (page: Page) => page.locator('.tile');
const pick = (page: Page) => page.locator('input[type=file]');
const uploaded = (page: Page, n: number) => expect(page.getByText(`${n} of ${n} photo${n === 1 ? '' : 's'} uploaded`)).toBeVisible({ timeout: 30_000 });

// Starts from an empty closet, so each test can count exactly. This only ever runs on the dev branch.
const api = process.env.VITE_API_URL!;
let token = '';
test.beforeAll(async ({ request }) => {
  await expect.poll(async () => {
    const res = await request.post(`${api}/sign-in`, { data: { email: process.env.WORN_EMAIL, password: process.env.WORN_PASSWORD } });
    token = (await res.json()).token ?? '';
    return res.status();
  }, { timeout: 20_000, intervals: [3000] }).toBe(200);
});
test.beforeEach(async ({ request }) => {
  const headers = { authorization: `Bearer ${token}` };
  const { items } = await (await request.get(`${api}/items`, { headers })).json();
  for (let i = 0; i < items.length; i += 100) {
    await request.post(`${api}/delete`, { headers, data: { itemIds: items.slice(i, i + 100).map((x: { id: string }) => x.id) } });
  }
});

type Kind = 'camera' | 'cutout';
async function photos(page: Page, n: number, kind: Kind = 'camera') {
  const [w, h] = kind === 'camera' ? [3024, 4032] : [1728, 2302];
  const out: { name: string; mimeType: string; buffer: Buffer }[] = [];
  for (let i = 0; i < n; i++) {
    const data = await page.evaluate(({ i, w, h, cutout }) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d')!;
      if (!cutout) { x.fillStyle = `hsl(${i * 36} 70% 50%)`; x.fillRect(0, 0, w, h); }
      x.fillStyle = cutout ? '#f6f6f6' : '#fff';
      x.fillRect(w * 0.25, h * 0.2, w * 0.5, h * 0.6 + i);
      return c.toDataURL(cutout ? 'image/png' : 'image/jpeg', 0.8).split(',')[1];
    }, { i, w, h, cutout: kind === 'cutout' });
    out.push({ name: `photo${i}.${kind === 'cutout' ? 'png' : 'jpg'}`, mimeType: kind === 'cutout' ? 'image/png' : 'image/jpeg', buffer: Buffer.from(data, 'base64') });
  }
  return out;
}

// The color actually shown on screen at a spot inside an element, given as fractions of its size.
async function pixel(page: Page, selector: string, fx: number, fy: number) {
  const box = (await page.locator(selector).first().boundingBox())!;
  const png = await page.screenshot({ clip: { x: Math.round(box.x + box.width * fx), y: Math.round(box.y + box.height * fy), width: 4, height: 4 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    return [...x.getImageData(2, 2, 1, 1).data].slice(0, 3);
  }, png.toString('base64'));
}
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 4);

test('add 10 photos, group with undo, set details for several, and reopen', async ({ page, context }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 10));
  await uploaded(page, 10);
  await expect(page.getByRole('heading', { name: 'Needs review' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(10);

  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  await page.getByRole('button', { name: 'Same item' }).click();
  await expect(tiles(page)).toHaveCount(9);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tiles(page)).toHaveCount(10);
  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  await page.getByRole('button', { name: 'Same item' }).click();
  await expect(tiles(page)).toHaveCount(9);

  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  await tiles(page).nth(2).click();
  await page.getByRole('button', { name: 'Details (3)' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Save to 3 items' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'T-shirt' }).click();
  await sheet.getByRole('button', { name: 'White' }).click();
  await sheet.getByRole('button', { name: 'Save to 3 items' }).click();
  await expect(tiles(page)).toHaveCount(6);

  // Close and reopen: still signed in, everything still there.
  await page.close();
  const again = await context.newPage();
  await again.goto('');
  await expect(again.getByRole('link', { name: '6 new items to review' })).toBeVisible();
  await expect(again.getByRole('button', { name: /^White T-shirt/ })).toHaveCount(3);
  await expect(again.getByRole('group', { name: 'Items per row' }).getByRole('button', { name: '4' })).toHaveAttribute('aria-pressed', 'true');

  await again.getByRole('button', { name: 'White T-shirt, 2 photos' }).click();
  await expect(again.getByRole('heading', { name: 'White T-shirt' })).toBeVisible();
  await again.reload();
  await expect(again.getByRole('heading', { name: 'White T-shirt' })).toBeVisible();
  const strip = again.getByRole('group', { name: 'Photos' });
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/, main$/);
  await strip.locator('[aria-pressed=false]').click();
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/^Photo \d$/);
  await again.getByRole('button', { name: 'Make main photo' }).click();
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/, main$/);
  await again.getByRole('button', { name: 'Open full size photo' }).click();
  await expect.poll(() => again.locator('.zoom img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1536, 2048]);
  await again.getByRole('button', { name: 'Close photo' }).click();
  await again.getByRole('button', { name: 'Split out' }).click();
  await expect(again.getByRole('button', { name: 'Split out' })).toHaveCount(0);

  await again.getByRole('link', { name: 'Closet' }).click();
  await again.getByRole('button', { name: 'Sign out' }).click();
  await expect(again.getByLabel('Password')).toBeVisible();
  const saved = () => again.evaluate(() => caches.keys().then((k) => k.filter((x) => x.startsWith('worn-photos'))));
  await expect.poll(saved).toEqual([]);
  await again.waitForTimeout(1500);
  expect(await saved()).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`a white cutout keeps its shape and size in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page);
    await pick(page).setInputFiles(await photos(page, 1, 'cutout'));
    await uploaded(page, 1);
    const stage = scheme === 'light' ? [195, 194, 190] : [85, 83, 79];
    const looksRight = async (selector: string) => {
      await expect(page.locator(`${selector} img`).first()).toBeVisible();
      await expect.poll(async () => near(await pixel(page, selector, 0.5, 0.5), [246, 246, 246])).toBe(true);
      expect(near(await pixel(page, selector, 0.12, 0.5), stage)).toBe(true);
    };
    await looksRight('.tile .stage');
    // Again from the network, with nothing saved on the phone.
    await page.evaluate(async () => { for (const k of await caches.keys()) if (k.startsWith('worn-photos')) await caches.delete(k); });
    await page.reload();
    await looksRight('.tile .stage');
    await page.getByRole('link', { name: 'Look closer' }).click();
    await looksRight('.hero');
    await page.getByRole('button', { name: 'Open full size photo' }).click();
    await looksRight('.zoom');
    expect(await page.locator('.zoom img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1728, 2302]);
  });
}

test('adding the same photo again makes no copy', async ({ page }) => {
  await signIn(page);
  const files = await photos(page, 2);
  await pick(page).setInputFiles(files);
  await uploaded(page, 2);
  await pick(page).setInputFiles(files);
  await expect(page.getByText('2 photos were already in your closet')).toBeVisible();
  await expect(tiles(page)).toHaveCount(2);
});

test('delete asks first, then removes items or a single photo', async ({ page }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3));
  await uploaded(page, 3);
  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(tiles(page)).toHaveCount(3);
  page.once('dialog', (d) => { expect(d.message()).toContain('Delete 2 items (2 photos)?'); void d.accept(); });
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await page.getByRole('link', { name: 'Look closer' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.getByText('Everything has a type.')).toBeVisible();
});

test('a failed photo can be retried without redoing the rest', async ({ browser }) => {
  // The service worker hides requests from page.route, so it is off for this test only.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page);
  let broken = true;
  let puts = 0;
  await page.route(/storage\..*\/full\//, (r) => {
    if (r.request().method() === 'PUT') {
      puts++;
      if (broken) { broken = false; return r.abort(); }
    }
    return r.continue();
  });
  await pick(page).setInputFiles(await photos(page, 3));
  await page.getByRole('button', { name: 'Retry 1 failed' }).click();
  await uploaded(page, 3);
  await expect(tiles(page)).toHaveCount(3);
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
