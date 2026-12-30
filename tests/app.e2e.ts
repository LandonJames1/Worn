import { devices, expect, test, webkit } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('');
  await page.getByLabel('Email').fill(process.env.WORN_EMAIL!);
  await page.getByLabel('Password').fill(process.env.WORN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(tab(page, 'Chat')).toBeVisible();
  await expect(page.getByText('Opening your closet')).toHaveCount(0);
}
const tab = (page: Page, name: string | RegExp) => page.getByRole('navigation').getByRole('link', { name });
const openSettings = async (page: Page) => { await tab(page, 'Settings').click(); };
const openTrips = async (page: Page) => { await tab(page, 'Outfits').click(); await page.getByRole('group', { name: 'Outfits, ideas, or trips' }).getByRole('link', { name: /Trips/ }).click(); };
const toReview = async (page: Page) => { await tab(page, /Closet/).click(); await page.getByRole('link', { name: 'to review' }).click(); };
const photoAction = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Photos', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name }).click();
};
const tiles = (page: Page) => page.locator('.tile');
const pick = (page: Page) => page.locator('input[accept="image/*"]');
const uploaded = (page: Page, n: number) => expect(page.getByText(`${n} of ${n} photo${n === 1 ? '' : 's'} uploaded`)).toBeVisible({ timeout: 30_000 });

// Starts from an empty closet, so each test can count exactly. This only ever runs on the restore branch, while the API tests use dev.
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
  const { items, outfits, trips, wears, wishes, dislikes, ideas, looks } = await (await request.get(`${api}/items`, { headers })).json();
  for (const { id } of wears) await request.post(`${api}/wears/delete`, { headers, data: { id } });
  for (const { id } of wishes) await request.post(`${api}/wishes/delete`, { headers, data: { id } });
  for (const { id } of dislikes) await request.post(`${api}/dislikes/delete`, { headers, data: { id } });
  for (const { id } of ideas) await request.post(`${api}/ideas/delete`, { headers, data: { id } });
  await request.post(`${api}/style`, { headers, data: { height: null, weight: null, build: null, tops: null, bottoms: null, shoes: null, chest: null, waist: null, hips: null, inseam: null, preferences: null } });
  if (looks.length) await request.post(`${api}/delete`, { headers, data: { photoIds: looks.map((l: { id: string }) => l.id) } });
  for (const { id } of outfits) await request.post(`${api}/outfits/delete`, { headers, data: { id } });
  for (const { id } of trips) await request.post(`${api}/trips/delete`, { headers, data: { id } });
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
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(10);
  await expect(page.locator('.note')).toHaveCount(10);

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
  await expect(tab(again, 'Closet, 6 new')).toBeVisible();
  await expect(again.getByRole('button', { name: /^White T-shirt/ })).toHaveCount(3);
  await expect(again.locator('.grid.cols4').first()).toBeVisible();

  await again.getByRole('button', { name: 'White T-shirt, 2 photos' }).click();
  await expect(again.getByRole('heading', { name: 'White T-shirt' })).toBeVisible();
  await again.reload();
  await expect(again.getByRole('heading', { name: 'White T-shirt' })).toBeVisible();
  const strip = again.getByRole('group', { name: 'Photos' });
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/, main$/);
  await strip.locator('[aria-pressed=false]').click();
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/^Photo \d$/);
  await photoAction(again, 'Make this the main photo');
  await expect(strip.locator('[aria-pressed=true]')).toHaveAccessibleName(/, main$/);
  await again.getByRole('button', { name: 'Open full size photo' }).click();
  await expect.poll(() => again.locator('.zoom img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1536, 2048]);
  await again.getByRole('button', { name: 'Close photo' }).click();
  await photoAction(again, 'Move to its own item');
  await expect(strip).toHaveCount(0);

  await openSettings(again);
  await expect(again.getByRole('progressbar', { name: 'Photos' })).toBeVisible();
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
    // The review button sits between the page's name and the count.
    await tab(page, /Closet/).click();
    await expect(page.getByRole('link', { name: 'to review' })).toBeVisible();
    // An empty inline box marks the line that each one stands on. The button's bottom edge must be on it too.
    const lines = await page.locator('h1 > *').evaluateAll((all) => all.map((e) => {
      const mark = document.createElement('span');
      mark.style.cssText = 'display:inline-block;width:0;height:0';
      e.append(mark);
      const { bottom } = mark.getBoundingClientRect();
      mark.remove();
      return bottom;
    }));
    expect(lines).toHaveLength(3);
    const button = (await page.locator('.todo b').boundingBox())!;
    lines.push(button.y + button.height);
    expect(Math.max(...lines) - Math.min(...lines)).toBeLessThan(1);
    await page.screenshot({ path: 'test-results/todo.png' });
    await toReview(page);
    await looksRight('.tile .stage');
    await page.getByRole('link', { name: 'Look closer' }).click();
    await looksRight('.hero');
    await page.getByRole('button', { name: 'Open full size photo' }).click();
    await looksRight('.zoom');
    expect(await page.locator('.zoom img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1728, 2302]);
  });
}

test('Claude suggests details, and nothing is saved until accepted', async ({ browser, request }) => {
  test.setTimeout(90_000);
  // The service worker would answer before the made-up errors below could.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  const headers = { authorization: `Bearer ${token}` };
  const saved = async () => ((await (await request.get(`${api}/items`, { headers })).json()).items as { type: string | null; fit: string | null; color: string | null; pattern: string | null }[])
    .map((i) => [i.type, i.fit, i.color, i.pattern].join());
  // Out of credit at first: the photos still arrive, and the app says why there are no suggestions. It does not keep trying.
  let asked = 0;
  let broken = true;
  const sent: string[] = [];
  await page.route('**/suggestions', (r) => {
    asked++;
    if (broken) return r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, json: { error: 'Your Claude account is out of credit.' } });
    sent.push(r.request().postDataJSON().image);
    return r.continue();
  });
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 5, 'cutout'));
  await uploaded(page, 5);
  await expect(page.getByText('out of credit')).toBeVisible();
  expect(asked).toBeLessThanOrEqual(3);
  await expect(tiles(page)).toHaveCount(5);

  // The upload message clears itself and moves the page up, so the button is only tapped after that.
  await expect(page.getByText('5 of 5 photos uploaded')).toHaveCount(0);
  broken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Navy and white boxy shirt, short sleeve, striped, nylon, water resistant?')).toHaveCount(5);
  await expect(page.getByText('out of credit')).toHaveCount(0);
  await expect(page.getByText('Claude is looking')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/suggest-review.png' });
  expect(await saved()).toEqual(Array(5).fill(',,,'));
  // Claude gets a small whole copy, with the clothing on plain gray.
  expect(sent).toHaveLength(5);
  const copy = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const at = (fx: number, fy: number) => [...x.getImageData(img.width * fx, img.height * fy, 1, 1).data].slice(0, 3);
    return { size: [img.width, img.height], corner: at(0.05, 0.05), middle: at(0.5, 0.5) };
  }, sent[0]);
  expect(copy.size).toEqual([841, 1120]);
  expect(near(copy.corner, [196, 196, 196]) && near(copy.middle, [246, 246, 246]), JSON.stringify(copy)).toBe(true);

  // Accept two, and undo.
  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  await page.screenshot({ path: 'test-results/suggest-picked.png' });
  await page.getByRole('button', { name: 'Accept (2)' }).click();
  await expect(tiles(page)).toHaveCount(3);
  expect((await saved()).sort()).toEqual([',,,', ',,,', ',,,', 'Shirt,Boxy,Navy, White,Striped', 'Shirt,Boxy,Navy, White,Striped']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tiles(page)).toHaveCount(5);
  expect(await saved()).toEqual(Array(5).fill(',,,'));

  // Use a suggestion as a starting point, and correct part of it.
  await tiles(page).nth(0).click();
  await page.getByRole('button', { name: 'Details (1)' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Claude suggests')).toBeVisible();
  await page.screenshot({ path: 'test-results/suggest-sheet.png' });
  await sheet.getByRole('button', { name: 'Black' }).click();
  await sheet.getByRole('button', { name: 'Use', exact: true }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(tiles(page)).toHaveCount(4);
  expect(await saved()).toContain('Shirt,Boxy,Black,Striped');

  // Fit and sleeves follow the type, and disappear where they make no sense.
  await tiles(page).nth(0).click();
  await page.getByRole('button', { name: 'Details (1)' }).click();
  await expect(sheet.getByRole('group', { name: 'Fit' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Jeans', exact: true }).click();
  await sheet.getByRole('button', { name: 'Wide leg' }).click();
  await expect(sheet.getByRole('group', { name: 'Sleeves' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'T-shirt' }).click();
  await expect(sheet.getByRole('button', { name: 'Wide leg' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Baggy' }).click();
  await sheet.getByRole('button', { name: 'Long sleeve' }).click();
  await sheet.getByRole('button', { name: 'Long sleeve' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/suggest-fit.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  // It was just reviewed, so it does not come back with what was not used.
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'Suggestions' })).toHaveCount(0);
  expect(await saved()).toContain('T-shirt,Baggy,,');

  // Search finds items that are still waiting for review, by what Claude suggested.
  await tab(page, /Closet/).click();
  await page.getByLabel('Search your closet').fill('rain');
  await expect(page.getByRole('heading', { name: 'To review' })).toBeVisible();
  await expect(page.getByText('5 of 5 items')).toBeVisible();
  await page.screenshot({ path: 'test-results/search-review.png' });
  await page.getByLabel('Search your closet').fill('');

  // Several colors at once. If they are all among the suggested ones, the rest are still offered on its page.
  await page.getByRole('button', { name: /^T-shirt/ }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await sheet.getByRole('button', { name: 'White', exact: true }).click();
  await sheet.getByRole('button', { name: 'Red', exact: true }).click();
  await sheet.getByRole('button', { name: 'Camo' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/colors.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'White and red T-shirt' })).toBeVisible();
  await expect(page.locator('.offer.beside')).not.toContainText('Navy and white');
  await page.getByRole('button', { name: 'Edit' }).click();
  await sheet.getByRole('button', { name: 'Red', exact: true }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.offer.beside')).toContainText('Navy and white');
  expect(await saved()).toContain('T-shirt,Baggy,White,');

  // Find it by fit, then add a label to it. Claude reads the label at a larger size.
  await tab(page, /Closet/).click();
  await page.getByRole('button', { name: 'Filter' }).click();
  await sheet.getByRole('button', { name: /^Baggy/ }).click();
  await sheet.getByRole('button', { name: 'Show 1 item' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await tiles(page).click();
  const chooser = page.waitForEvent('filechooser');
  await photoAction(page, 'Add photos');
  await (await chooser).setFiles((await photos(page, 1)).map((p) => ({ ...p, name: 'label.jpg' })));
  await expect(page.getByText('1 photo added')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Photo 2' }).click();
  const read = sent.length;
  await photoAction(page, 'This is a label');
  await expect(page.getByText('80% cotton, 20% polyester, Gap, size M')).toBeVisible();
  await expect(page.getByText('Navy Rain Shirt')).toBeVisible();
  expect(sent).toHaveLength(read + 1);
  expect(await page.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/jpeg;base64,${b64}`; await i.decode(); return i.height; }, sent[read])).toBe(1400);
  await page.screenshot({ path: 'test-results/suggest-label.png' });
  // News about an item already in the closet also waits in Review.
  await page.evaluate(() => { (window as unknown as { back: string }).back = location.hash; location.hash = '#/review'; });
  await expect(page.getByRole('heading', { name: 'Suggestions' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(4);
  await expect(tiles(page).last()).toContainText('80% cotton');
  await page.screenshot({ path: 'test-results/suggestions-section.png', fullPage: true });
  await tiles(page).last().click();
  await expect(page.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await page.evaluate(() => { location.hash = (window as unknown as { back: string }).back; });
  await page.getByRole('button', { name: 'Accept' }).click();
  // Pop-ups show at the top, and only briefly, even with Undo.
  const popup = page.locator('.toast', { hasText: 'Accepted' });
  await expect(popup).toBeVisible();
  expect((await popup.boundingBox())!.y).toBeLessThan(80);
  await page.screenshot({ path: 'test-results/popup.png' });
  await expect(popup).toHaveCount(0, { timeout: 3500 });
  await expect(page.locator('dd', { hasText: '80% cotton, 20% polyester' })).toBeVisible();
  await expect(page.getByText('Claude suggests')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Navy Rain Shirt' })).toBeVisible();
  await tab(page, /Closet/).click();
  await page.getByRole('link', { name: 'to review' }).click();

  // Coming back later does not pay again.
  const before = asked;
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.getByText('Navy and white boxy shirt, short sleeve, striped, nylon, water resistant?')).toHaveCount(3);
  await openSettings(page);
  await expect(page.getByText(/^(Less than )?\$[\d.]+ of \$5$/)).toBeVisible();
  await page.getByText(/^(Less than )?\$[\d.]+ of \$5$/).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/suggest-settings.png' });
  expect(asked).toBe(before);
});

test('adding the same photo again makes no copy', async ({ page }) => {
  await signIn(page);
  const files = await photos(page, 2);
  await pick(page).setInputFiles(files);
  await uploaded(page, 2);
  await pick(page).setInputFiles(files);
  await expect(page.getByText('2 photos were already in your closet')).toBeVisible();
  await expect(page.locator('.progress')).toHaveCount(0, { timeout: 4000 });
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
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Everything has a type.')).toBeVisible();
});

// Adds items with known details straight through the API, reusing real uploads made by the app.
async function details(request: APIRequestContext, sets: object[]) {
  const headers = { authorization: `Bearer ${token}` };
  const { items } = await (await request.get(`${api}/items`, { headers })).json();
  expect(items).toHaveLength(sets.length);
  for (const [i, set] of sets.entries()) await request.post(`${api}/items/details`, { headers, data: { itemIds: [items[i].id], set } });
}

test('search, filter, archive, and undo in the closet', async ({ page, request }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3));
  await uploaded(page, 3);
  await details(request, [{ type: 'T-shirt', color: 'White', brand: 'Gap' }, { type: 'Jeans', color: 'Blue' }, { type: 'Coat', color: 'Blue' }]);
  await page.goto('');
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);
  const search = page.getByRole('searchbox');
  await search.fill('blue');
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.getByText('2 of 3 items')).toBeVisible();
  await page.getByRole('button', { name: 'Filter' }).click();
  // Tops, Bottoms, and so on are in here, and only here.
  await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Layers, 1 item' }).click();
  await page.getByRole('button', { name: 'Show 1 item' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove filter: Layers' }).click();
  await expect(tiles(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'Coat, 1 item' }).click();
  await page.getByRole('button', { name: 'Show 1 item' }).click();
  await expect(tiles(page)).toHaveCount(1);

  // Opening an item and coming back keeps the search and filter.
  await tiles(page).click();
  await expect(page.getByRole('heading', { name: 'Blue coat' })).toBeVisible();
  await tab(page, 'Closet').click();
  await expect(search).toHaveValue('blue');
  await page.getByRole('button', { name: 'Remove filter: Coat' }).click();
  await expect(tiles(page)).toHaveCount(2);

  // Select all only takes what is showing.
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('Archived 2 items')).toBeVisible();
  await expect(page.getByText('Nothing in your closet matches.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tiles(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'No brand, 2 items' }).click();
  await page.getByRole('button', { name: 'Show 2 items' }).click();
  await tiles(page).first().click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(tiles(page)).toHaveCount(1);
  await openSettings(page);
  await page.getByRole('link', { name: 'Archive' }).click();
  await tiles(page).click();
  await page.getByRole('button', { name: 'Restore (1)' }).click();
  await expect(page.getByText('Nothing is archived.')).toBeVisible();
});

test('add a label, replace a photo, and go back to the earlier one', async ({ page }) => {
  await signIn(page);
  const files = await photos(page, 3);
  await pick(page).setInputFiles(files[0]);
  await uploaded(page, 1);
  await page.getByRole('link', { name: 'Look closer' }).click();
  const choose = async (button: string, file: (typeof files)[number]) => {
    const chooser = page.waitForEvent('filechooser');
    await photoAction(page, button);
    await (await chooser).setFiles(file);
  };
  const strip = page.getByRole('group', { name: 'Photos' }).getByRole('button');
  await choose('Add photos', files[1]);
  await page.getByRole('button', { name: 'Photo 2', exact: true }).click({ timeout: 20_000 });
  await photoAction(page, 'This is a label');
  await expect(page.getByRole('button', { name: 'Photo 2, label' })).toBeVisible();
  await strip.first().click();
  await choose('Replace this photo', files[2]);
  await expect(page.getByText('Photo replaced')).toBeVisible({ timeout: 20_000 });
  await expect(strip).toHaveCount(2);
  await photoAction(page, 'Go back to an earlier photo');
  await page.getByRole('button', { name: 'Use this one' }).click();
  await expect(page.getByText('Changed to the earlier photo')).toBeVisible();
  await expect(strip).toHaveCount(2);
  await expect(strip.first()).toHaveAccessibleName('Photo 1, main');
  await photoAction(page, 'Go back to an earlier photo');
  await expect(page.getByRole('button', { name: 'Use this one' })).toHaveCount(1);
});

test('name an item and find it, with the bottom bar always in place and nothing touching the edges', async ({ page }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 4));
  await uploaded(page, 4);
  const bar = page.getByRole('navigation');
  const place = await bar.boundingBox();
  const width = page.viewportSize()!.width;
  const check = async () => {
    const edges = await page.locator('main img, main button, main a, main h1, main input:not([hidden])').evaluateAll((all) => all
      .filter((e) => !e.closest('nav') && !e.classList.contains('zoom')).map((e) => e.getBoundingClientRect()).filter((r) => r.width)
      .flatMap((r) => [r.left, innerWidth - r.right]));
    expect(edges.length).toBeGreaterThan(0);
    // Headings span the page and pad their text instead.
    expect(Math.min(...edges.filter((e) => e !== 0))).toBeGreaterThanOrEqual(6);
    for (const img of await page.locator('main img').all()) {
      const box = (await img.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 16);
    }
  };
  await expect(page.locator('.tile img')).toHaveCount(4);
  await expect(page.locator('.note')).toHaveCount(4);
  await check();

  await tiles(page).first().click();
  await expect(bar).toBeHidden();
  await page.getByRole('button', { name: 'Details (1)' }).click();
  await page.getByLabel('Name').fill("Dad's old jacket");
  await page.getByRole('button', { name: 'Jacket', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(tiles(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Details (3)' }).click();
  await expect(page.getByLabel('Name')).toHaveCount(0);
  await page.getByRole('button', { name: 'Jacket', exact: true }).click();
  await page.getByRole('button', { name: 'Save to 3 items' }).click();

  await tab(page, 'Closet').click();
  await expect(page.locator('.tile img')).toHaveCount(4);
  // Pinch in and out. Fingers apart shows fewer items per row, and the page itself never zooms.
  const pinch = (from: number, to: number) => page.evaluate(([from, to]) => {
    const send = (type: string, gap: number) => document.querySelector('.tile')!.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }),
      { touches: gap ? [{ clientX: 180 - gap / 2, clientY: 400 }, { clientX: 180 + gap / 2, clientY: 400 }] : [] }));
    send('touchstart', from);
    const free = send('touchmove', to);
    send('touchend', 0);
    return free;
  }, [from, to]);
  for (const [from, to, cols] of [[100, 140, 3], [100, 140, 2], [100, 140, 2], [140, 100, 3], [140, 100, 4], [140, 100, 5], [140, 100, 6], [140, 100, 6], [100, 105, 6], [100, 140, 5]]) {
    expect(await pinch(from, to)).toBe(false);
    await expect(page.locator(`.grid.cols${cols}`).first()).toBeVisible();
    await page.waitForTimeout(280);
    await check();
  }
  await page.reload();
  await expect(page.locator('.grid.cols5').first()).toBeVisible();
  await openSettings(page);
  await expect(page.getByText('Items per row')).toHaveCount(0);
  await check();
  await tab(page, 'Closet').click();
  for (const cols of [4, 3, 2]) {
    await pinch(100, 140);
    await expect(page.locator(`.grid.cols${cols}`).first()).toBeVisible();
    await page.waitForTimeout(280);
  }
  await tab(page, 'Closet').click();
  await expect(page.locator('.tile img')).toHaveCount(4);
  await page.evaluate(() => scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  expect(await bar.boundingBox()).toEqual(place);
  await page.getByRole('searchbox').fill('dads old');
  await expect(tiles(page)).toHaveCount(1);
  await tiles(page).click();
  await expect(page.getByRole('heading', { name: "Dad's old jacket" })).toBeVisible();
  await expect(page.getByText("Dad's old jacket")).toHaveCount(1);
  await expect(page.locator('.hero img')).toBeVisible();
  await check();
  expect(await bar.boundingBox()).toEqual(place);
  await page.getByRole('button', { name: 'Open full size photo' }).click();
  await expect(page.locator('.zoom img')).toBeVisible();
  await check();
});

test('the bottom bar steps aside while typing, on every page', async ({ page, request }) => {
  // Stands in for the iPhone keyboard, which opens a moment after a field is selected.
  await page.addInitScript(() => {
    const seen = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: seen });
    const set = () => setTimeout(() => {
      const open = document.activeElement?.matches('textarea, input:not([type=checkbox], [type=file], [type=date])');
      seen.height = open ? innerHeight - 336 : innerHeight;
      seen.dispatchEvent(new Event('resize'));
    }, 250);
    document.addEventListener('focusin', set);
    document.addEventListener('focusout', set);
  });
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 1));
  await uploaded(page, 1);
  await details(request, [{ type: 'Shirt' }]);
  await page.goto('');
  await page.reload();
  const bar = page.getByRole('navigation');
  await expect(bar.locator('a, button')).toHaveText(['Closet', 'Outfits', 'Add', 'Chat', 'Settings']);
  const place = await bar.boundingBox();
  const fields: [string, string][] = [['#/', 'Search your closet'], ['#/chat', 'Message'], ['#/style', 'Feet'], ['#/style', 'Build'], ['#/style', 'Preferences']];
  for (const [hash, name] of fields) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    const field = page.getByLabel(name, { exact: true });
    await expect(bar).toBeVisible();
    await field.click();
    await expect(bar, name).toBeHidden();
    await page.waitForTimeout(600);
    await expect(bar, name).toBeHidden();
    if (hash === '#/chat') {
      const ask = (await page.locator('.ask').boundingBox())!;
      expect(Math.abs(ask.y + ask.height - (page.viewportSize()!.height - 336))).toBeLessThanOrEqual(1);
    }
    await field.blur();
    await expect(bar, name).toBeVisible();
    expect(await bar.boundingBox()).toEqual(place);
  }
  // Leaving a page while typing brings the bar back too. A checkbox or button never hides it.
  await page.getByLabel('Feet').focus();
  await expect(bar).toBeHidden();
  await page.evaluate(() => { location.hash = '#/trips'; });
  await expect(bar).toBeVisible();
  await expect(tab(page, 'Outfits')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'New trip' }).click();
  await page.getByLabel('Destination').fill('Rome');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Rome' })).toBeVisible();
  await expect(bar).toBeVisible();
  await openTrips(page);
  await expect(page.getByRole('link', { name: /Rome/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/trips.png' });
  await tab(page, 'Outfits').click();
  await expect(page.getByRole('link', { name: 'New outfit' })).toBeVisible();
  await page.screenshot({ path: 'test-results/outfits.png' });
  await tab(page, 'Closet').click();
  await expect(tiles(page)).toHaveCount(1);
  await page.screenshot({ path: 'test-results/closet.png' });
});

test('the chat stays in place after the keyboard closes, whatever the iPhone reports', async ({ page }) => {
  // Stands in for the iPhone: a keyboard that covers part of the screen, and that is still reported after it closed.
  await page.addInitScript(() => {
    const seen = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: seen });
    Object.assign(window, { cover: (height: number, offsetTop: number) => { Object.assign(seen, { height, offsetTop }); seen.dispatchEvent(new Event('resize')); seen.dispatchEvent(new Event('scroll')); } });
  });
  const cover = (height: number, top: number) => page.evaluate(([h, t]) => (window as unknown as { cover: (h: number, t: number) => void }).cover(h, t), [height, top]);
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 1));
  await uploaded(page, 1);
  await tab(page, 'Chat').click();
  const screen = page.viewportSize()!.height;
  const [bar, ask, box] = [page.getByRole('navigation'), page.locator('.ask'), page.getByLabel('Message', { exact: true })];
  const bottom = async (e: typeof bar) => { const b = (await e.boundingBox())!; return Math.round(b.y + b.height); };
  const settled = async () => {
    await expect(bar).toBeVisible();
    expect(await bottom(bar)).toBe(screen);
    expect(await bottom(ask)).toBe(Math.round((await bar.boundingBox())!.y));
  };
  await settled();
  let answers = 0;
  for (const [height, top] of [[350, 0], [330, 120]]) {
    await box.click();
    await cover(height, top);
    await expect(bar).toBeHidden();
    expect(await bottom(ask)).toBe(height + top);
    await box.fill('Which pieces go together, and why? '.repeat(6));
    await page.getByRole('button', { name: 'Send' }).click();
    // The keyboard closes, but the iPhone goes on saying that part of the screen is covered.
    await settled();
    await cover(height, top);
    await settled();
    await expect(page.locator('.said')).toHaveCount(++answers, { timeout: 20_000 });
    await expect(page.getByText('Claude is thinking')).toHaveCount(0);
    await settled();
  }
  // The keyboard goes away but the box stays selected, with only the thin strip above the keyboard left. The bar comes back.
  await box.click();
  await cover(350, 0);
  await expect(bar).toBeHidden();
  await cover(screen - 60, 0);
  await expect(bar).toBeVisible();
  await expect(box).toBeFocused();
  expect(await bottom(bar)).toBe(screen - 60);
  expect(await bottom(ask)).toBe(Math.round((await bar.boundingBox())!.y));
  // Selected without any keyboard at all.
  await cover(screen, 0);
  await page.waitForTimeout(800);
  await settled();
  // A tap on the messages puts the keyboard away, even if the iPhone goes on saying that it is there.
  await cover(350, 0);
  await expect(bar).toBeHidden();
  await page.locator('.said').last().click();
  await expect(box).not.toBeFocused();
  await settled();
  // The bar is back at the very moment the keyboard starts to close, never after a gap.
  await cover(screen, 0);
  await box.click();
  await cover(350, 0);
  await page.waitForTimeout(800);
  await expect(bar).toBeHidden();
  const back = await box.evaluate((e) => { (e as HTMLElement).blur(); return Math.round(document.querySelector('nav')!.getBoundingClientRect().bottom); });
  expect(back).toBe(screen);
  await settled();
  // The page has nothing to scroll, so the iPhone cannot push it up or down.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)).toBe(0);
  // Only the messages scroll.
  const talk = page.locator('.talk');
  await page.waitForTimeout(800);
  await talk.evaluate((e) => { e.scrollTop = 200; });
  await settled();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.waitForTimeout(100);
  await tab(page, 'Settings').click();
  await expect(talk).toHaveCount(0);
  await tab(page, 'Chat').click();
  expect(await talk.evaluate((e) => e.scrollTop)).toBe(200);
  await settled();
  // Other pages scroll as before.
  await tab(page, /Closet/).click();
  await expect(tiles(page)).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden');
});

test('an outfit is shown as worn, with the jacket on or off', async ({ page, request }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 4, 'cutout'));
  await uploaded(page, 4);
  await details(request, [{ type: 'T-shirt' }, { type: 'Jeans' }, { type: 'Coat' }, { type: 'Shoes' }]);
  await page.goto('');
  await page.reload();
  await tab(page, 'Outfits').click();
  await page.getByRole('link', { name: 'New outfit' }).click();
  // The picture grows as pieces are picked.
  for (const [n, type] of ['Shoes', 'Coat', 'Jeans', 'T-shirt'].entries()) {
    await page.getByRole('button', { name: `${type}, 1 photo`, exact: true }).click();
    await expect(page.locator('.dressing .figure img')).toHaveCount(n + 1);
  }
  await page.screenshot({ path: 'test-results/dressing.png' });
  // An outfit needs a name.
  await page.getByRole('button', { name: 'Save (4)' }).click();
  await expect(page.getByText('Name this outfit')).toBeVisible();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.screenshot({ path: 'test-results/needs-name.png' });
  await page.getByLabel('Name').fill('Cold day');
  await page.getByRole('button', { name: 'Save (4)' }).click();
  const { items } = await (await request.get(`${api}/items`, { headers: { authorization: `Bearer ${token}` } })).json();
  const id = (type: string) => items.find((i: { type: string }) => i.type === type).id;
  const piece = (type: string) => page.locator(`.worn [data-piece="${id(type)}"]`);
  // The cutouts are a plain block in the middle of an empty photo. Its place on the screen follows from the photo's.
  const seen = async (type: string) => { const b = (await piece(type).boundingBox())!; return { x: b.x + b.width * .25, w: b.width / 2, y: b.y + b.height * .2, h: b.height * .6 }; };
  await expect(page.locator('.worn .figure img')).toHaveCount(4);
  const [tee, jeans, coat, shoes] = [await seen('T-shirt'), await seen('Jeans'), await seen('Coat'), await seen('Shoes')];
  expect(jeans.y).toBeGreaterThan(tee.y);
  expect(jeans.y).toBeLessThan(coat.y + coat.h);
  expect(shoes.y).toBeGreaterThan(jeans.y + jeans.h / 2);
  expect(coat.w).toBeGreaterThan(tee.w);
  const stage = (await page.locator('.worn .stage').boundingBox())!;
  expect(stage.y + stage.height).toBeLessThanOrEqual((await page.getByRole('navigation').boundingBox())!.y);
  for (const p of [tee, jeans, coat, shoes]) {
    expect(Math.abs(p.x + p.w / 2 - stage.x - stage.width / 2)).toBeLessThan(3);
    expect(p.y).toBeGreaterThan(stage.y);
    expect(p.y + p.h).toBeLessThan(stage.y + stage.height);
  }
  await page.screenshot({ path: 'test-results/worn.png' });
  await page.getByRole('button', { name: 'Jacket off' }).click();
  await expect(page.getByRole('button', { name: 'Jacket off' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Jacket on' })).toBeVisible();
  await expect(page.locator('.worn .figure img')).toHaveCount(3);
  await expect(piece('Coat')).toHaveCount(0);
  expect((await seen('Jeans')).y).toBeCloseTo(jeans.y, 0);
  // Every piece can still be opened below.
  await expect(tiles(page)).toHaveCount(4);
  await tab(page, 'Outfits').click();
  await expect(page.locator('.tile .figure img')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/outfit-list.png' });
});

test('a shirt with an open photo can be shown open or closed over a T-shirt', async ({ page, request }) => {
  await signIn(page);
  const make = (kind: string) => page.evaluate((k) => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1200;
    const x = c.getContext('2d')!;
    x.fillStyle = { tee: '#f00', jeans: '#00f' }[k] ?? '#0a0';
    if (k === 'open') { x.fillRect(150, 200, 200, 800); x.fillRect(550, 200, 200, 800); } else x.fillRect(200, 200, 500, 800);
    return c.toDataURL('image/png').split(',')[1];
  }, kind).then((b) => ({ name: `${kind}.png`, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
  // One at a time, so each item is known.
  const headers = { authorization: `Bearer ${token}` };
  const load = async () => (await (await request.get(`${api}/items`, { headers })).json()).items as { id: string; photos: { id: string }[] }[];
  const ids: Record<string, string> = {};
  for (const [kind, type] of [['tee', 'T-shirt'], ['jeans', 'Jeans'], ['shirt', 'Shirt']]) {
    await pick(page).setInputFiles(await make(kind));
    await expect.poll(async () => (await load()).length, { timeout: 20_000 }).toBe(Object.keys(ids).length + 1);
    ids[kind] = (await load()).find((i) => !Object.values(ids).includes(i.id))!.id;
    await request.post(`${api}/items/details`, { headers, data: { itemIds: [ids[kind]], set: { type } } });
    await page.reload();
    await expect(tab(page, 'Chat')).toBeVisible();
  }
  const outfit = crypto.randomUUID();
  await request.post(`${api}/outfits/save`, { headers, data: { id: outfit, name: 'Layered', itemIds: Object.values(ids) } });
  await page.goto(`#/outfit/${outfit}`);
  await page.reload();
  await expect(page.locator('.worn .figure img')).toHaveCount(3);
  await expect(page.locator('.opens')).toHaveCount(0);

  // Add the open photo to the shirt.
  await page.goto(`#/item/${ids.shirt}`);
  const chooser = page.waitForEvent('filechooser');
  await photoAction(page, 'Add photos');
  await (await chooser).setFiles(await make('open'));
  await page.getByRole('button', { name: 'Photo 2', exact: true }).click({ timeout: 20_000 });
  await photoAction(page, 'This is the open photo');
  await expect(page.getByRole('button', { name: 'Photo 2, open' })).toBeVisible();
  await expect(page.locator('.tag')).toHaveText('Open');

  await page.goto(`#/outfit/${outfit}`);
  const middle = () => pixel(page, `.worn [data-piece="${ids.shirt}"]`, .5, .4);
  const spot = (k: string) => page.locator(`.worn [data-piece="${ids[k]}"]`).boundingBox();
  await expect(page.getByRole('button', { name: 'Close shirt' })).toBeVisible();
  await expect.poll(async () => near(await middle(), [255, 0, 0]), { timeout: 10_000 }).toBe(true);
  const before = [await spot('tee'), await spot('jeans')];
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'test-results/shirt-open.png' });
  await page.getByRole('button', { name: 'Close shirt' }).click();
  await expect.poll(async () => near(await middle(), [0, 170, 0]), { timeout: 10_000 }).toBe(true);
  expect([await spot('tee'), await spot('jeans')]).toEqual(before);
  await page.screenshot({ path: 'test-results/shirt-closed.png' });
  await page.getByRole('button', { name: 'Open shirt' }).click();
  await expect.poll(async () => near(await middle(), [255, 0, 0]), { timeout: 10_000 }).toBe(true);
});

test('a tie hangs from the shirt collar in an outfit', async ({ page, request }) => {
  await signIn(page);
  const files = await page.evaluate(() => (['tie', 'pants', 'shirt'] as const).map((k) => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1200;
    const x = c.getContext('2d')!;
    const shape = (color: string, p: number[]) => { x.fillStyle = color; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.fill(); };
    if (k === 'tie') { shape('#a00', [415, 100, 485, 100, 465, 170, 435, 170]); shape('#a00', [435, 170, 465, 170, 520, 1000, 450, 1080, 380, 1000]); }
    if (k === 'pants') shape('#345', [270, 50, 630, 50, 690, 1150, 540, 1150, 450, 350, 360, 1150, 210, 1150]);
    if (k === 'shirt') { shape('#def', [340, 100, 560, 100, 760, 200, 870, 900, 760, 920, 680, 420, 680, 1050, 220, 1050, 220, 420, 140, 920, 30, 900, 140, 200]); shape('#fff', [340, 100, 560, 100, 550, 210, 450, 150, 350, 210]); }
    return { name: k, b64: c.toDataURL('image/png').split(',')[1] };
  }));
  await pick(page).setInputFiles(files.map((f) => ({ name: `${f.name}.png`, mimeType: 'image/png', buffer: Buffer.from(f.b64, 'base64') })));
  await uploaded(page, 3);
  const headers = { authorization: `Bearer ${token}` };
  const load = async () => (await (await request.get(`${api}/items`, { headers })).json()).items as { id: string; photos: { thumbMaskUrl: string }[] }[];
  // Told apart by shape, because uploads can arrive in any order.
  const ids: Record<string, string> = {};
  for (const i of await load()) {
    const png = (await (await request.get(i.photos[0].thumbMaskUrl)).body()).toString('base64');
    const solid = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const c = document.createElement('canvas'); c.width = 90; c.height = 120;
      const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 90, 120);
      return x.getImageData(0, 0, 90, 120).data.filter((v, n) => n % 4 === 3 && v > 100).length / 10800;
    }, png);
    ids[solid < .15 ? 'Tie' : solid < .45 ? 'Pants' : 'Shirt'] = i.id;
  }
  expect(Object.keys(ids).sort()).toEqual(['Pants', 'Shirt', 'Tie']);
  // Tie is a type that can be picked.
  await page.goto(`#/item/${ids.Tie}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tie', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  for (const type of ['Pants', 'Shirt']) await request.post(`${api}/items/details`, { headers, data: { itemIds: [ids[type]], set: { type } } });
  const outfit = crypto.randomUUID();
  await request.post(`${api}/outfits/save`, { headers, data: { id: outfit, name: 'Dinner', itemIds: Object.values(ids) } });
  await page.goto(`#/outfit/${outfit}`);
  await page.reload();
  await expect(page.locator('.worn .figure img')).toHaveCount(3);
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'test-results/tie.png' });
  // The knot is on the shirt, just below its collar, and the tie is in front.
  const order = await page.locator('.worn [data-piece]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.piece));
  expect(order).toEqual([ids.Pants, ids.Shirt, ids.Tie]);
  const [t, s] = await Promise.all(['Tie', 'Shirt'].map(async (k) => (await page.locator(`.worn [data-piece="${ids[k]}"]`).boundingBox())!));
  const [knot, collar] = [t.y + t.height / 12, s.y + s.height / 12];
  expect(knot).toBeGreaterThan(collar);
  expect(knot - collar).toBeLessThan(s.height * .07);
  expect(Math.abs(t.x + t.width / 2 - s.x - s.width / 2)).toBeLessThan(3);
});

test('an outfit in the chat has a jacket button in its corner and a row of its pieces', async ({ browser, request }) => {
  // The answer is made up here, and a service worker would hide the question from the test.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 7, 'cutout'));
  await uploaded(page, 7);
  await details(request, ['Jacket', 'T-shirt', 'Jeans', 'Shoes', 'Hat', 'Bag', 'Belt'].map((type) => ({ type })));
  await page.goto('');
  await page.reload();
  const { items } = await (await request.get(`${api}/items`, { headers: { authorization: `Bearer ${token}` } })).json();
  const itemIds = items.map((i: { id: string }) => i.id);
  await page.route('**/chat', (r) => (r.request().method() === 'POST'
    ? r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { text: 'Here is one.', cards: [{ kind: 'outfit', name: 'Rainy Day', note: 'It keeps the rain off.', itemIds }], trip: null, remember: null, buy: [] } })
    : r.continue()));
  await tab(page, 'Chat').click();
  await page.getByLabel('Message', { exact: true }).fill('An outfit for rain');
  await page.getByRole('button', { name: 'Send' }).click();
  const look = page.getByRole('region', { name: 'Rainy Day' });
  await expect(look.locator('.figure img')).toHaveCount(7);
  const [picture, button] = [(await look.locator('.framed').boundingBox())!, look.getByRole('button', { name: 'Jacket off' })];
  const corner = (await button.boundingBox())!;
  expect([picture.x, picture.width]).toEqual([16, page.viewportSize()!.width - 32]);
  expect(picture.x + picture.width - corner.x - corner.width).toBe(8);
  expect(corner.y - picture.y).toBe(8);
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'test-results/chat-outfit.png' });
  await button.click();
  await expect(look.locator('.figure img')).toHaveCount(6);
  await expect(look.getByRole('button', { name: 'Jacket on' })).toBeVisible();
  // The row scrolls sideways by itself, the page does not, and the last piece opens.
  const dock = look.getByRole('list', { name: 'Items' });
  await expect(dock.getByRole('link')).toHaveCount(7);
  await dock.scrollIntoViewIfNeeded();
  expect(await dock.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await page.locator('.talk').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  const last = dock.getByRole('link').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('img')).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-dock.png' });
  const name = (await last.getAttribute('aria-label'))!;
  await last.click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
});

test('an outfit uses what Claude suggested for a piece that is not reviewed yet', async ({ page, request }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 2, 'cutout'));
  await uploaded(page, 2);
  const headers = { authorization: `Bearer ${token}` };
  const load = async () => (await (await request.get(`${api}/items`, { headers })).json()).items as { id: string; type: string | null; suggestion: { type: string } | null }[];
  await expect.poll(async () => (await load()).filter((i) => i.suggestion?.type === 'Shirt').length, { timeout: 20_000 }).toBe(2);
  const [top, bottom] = await load();
  await request.post(`${api}/items/details`, { headers, data: { itemIds: [bottom.id], set: { type: 'Pants' } } });
  const outfit = crypto.randomUUID();
  await request.post(`${api}/outfits/save`, { headers, data: { id: outfit, name: 'Half reviewed', itemIds: [bottom.id, top.id] } });
  await page.reload();
  await tab(page, 'Outfits').click();
  await page.getByRole('button', { name: 'Half reviewed, 2 items' }).click();
  const [shirt, pants] = [page.locator(`.worn [data-piece="${top.id}"]`), page.locator(`.worn [data-piece="${bottom.id}"]`)];
  await expect(shirt.locator('img')).toBeVisible();
  const [a, b] = [(await shirt.boundingBox())!, (await pants.boundingBox())!];
  expect(Math.abs(a.x + a.width / 2 - b.x - b.width / 2)).toBeLessThan(3);
  expect(b.y).toBeGreaterThan(a.y);
  expect((await load()).find((i) => i.id === top.id)!.type).toBeNull();
});

test('build an outfit, plan a trip, and pack', async ({ page, request }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 4));
  await uploaded(page, 4);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Coat' }, { type: 'Hat' }]);
  await page.goto('');
  await page.reload();
  const choose = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const make = async (name: string, ...items: string[]) => {
    await tab(page, /Outfits/).click();
    await page.getByRole('link', { name: 'New outfit' }).click();
    await expect(page.getByRole('button', { name: 'Save (0)' })).toBeDisabled();
    await page.getByLabel('Name').fill(name);
    for (const i of items) await choose(`${i}, 1 photo`);
    await choose(`Save (${items.length})`);
    // The message from an earlier save can still be on the screen, so the outfit's own page is what shows that this one is done.
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByText('Outfit saved')).toBeVisible();
  };
  await make('Museum day', 'White T-shirt', 'Blue jeans');
  await expect(page.getByRole('heading', { name: 'Museum day' })).toBeVisible();
  await make('Errands', 'Coat', 'Blue jeans');
  // One saved before names were needed still shows, and gets its name when it is edited.
  const headers = { authorization: `Bearer ${token}` };
  const plans = async () => (await (await request.get(`${api}/items`, { headers })).json()).outfits as { id: string; name: string | null; itemIds: string[] }[];
  const errands = (await plans()).find((o) => o.name === 'Errands')!;
  await request.post(`${api}/outfits/save`, { headers, data: { ...errands, name: '' } });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Unnamed outfit' })).toBeVisible();
  await choose('Edit');
  await page.getByLabel('Name').fill('Errands');
  await choose('Remove Coat');
  await choose('White T-shirt, 1 photo');
  await choose('Save (2)');
  await expect(page.getByRole('heading', { name: 'Errands' })).toBeVisible();
  await expect(page.locator('.worn .figure img')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /jacket/i })).toHaveCount(0);

  await openTrips(page);
  await choose('New trip');
  await page.getByLabel('Destination').fill('Rome');
  await page.getByLabel('First day').fill('2027-05-03');
  await page.getByLabel('Last day').fill('2027-05-01');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await page.getByLabel('Last day').fill('2027-05-09');
  await choose('Save');
  await expect(page.getByRole('heading', { name: 'Rome' })).toBeVisible();
  await expect(page.getByText(/May 3.*9, 2027/)).toBeVisible();
  await choose('Outfits');
  await choose('Museum day, 2 items');
  await choose('Errands, 2 items');
  await choose('Save (2)');
  await choose('Items');
  await choose('Hat, 1 photo');
  await choose('Blue jeans, 1 photo');
  await choose('Save (2)');

  // Jeans are in both outfits and were added on their own, but there is one pair to pack.
  await expect(page.getByText('0 of 3')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(3);
  await page.getByRole('checkbox', { name: 'Blue jeans' }).check();
  await expect(page.getByText('1 of 3')).toBeVisible();
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Blue jeans' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Blue jeans' }).uncheck();
  await expect(page.getByText('0 of 3')).toBeVisible();
  await openTrips(page);
  await expect(page.getByRole('link', { name: /Rome.*0 of 3 packed/ })).toBeVisible();

  // Deleting clothes says what else it affects. Deleting an outfit keeps the clothes.
  await tab(page, 'Closet').click();
  await choose('Blue jeans, 1 photo');
  page.once('dialog', (d) => { expect(d.message()).toContain('removes it from 2 outfits and 1 trip'); void d.dismiss(); });
  await choose('Delete');
  await tab(page, 'Outfits').click();
  await choose('Museum day, 2 items');
  page.once('dialog', (d) => d.accept());
  await choose('Delete');
  await expect(tiles(page)).toHaveCount(1);
  await tab(page, 'Closet').click();
  await expect(tiles(page)).toHaveCount(4);
});

test('chat about the closet, save an outfit it suggests, and start over', async ({ page, request }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3, 'cutout'));
  await uploaded(page, 3);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Coat' }]);
  await page.goto('');
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);
  await tab(page, 'Chat').click();
  const box = page.getByLabel('Message', { exact: true });
  const sent: { itemIds: string[]; sheets: string[]; messages: { role: string }[] }[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/chat') && r.method() === 'POST') sent.push(r.postDataJSON()); });
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
  await box.fill('What goes with my jeans? fake:slow');
  await box.press('Enter');
  await expect(page.getByText('Claude is thinking')).toBeVisible();
  // Looking around while Claude thinks does not lose the answer.
  await tab(page, 'Closet').click();
  await tab(page, 'Chat').click();
  await expect(page.getByText('You said: What goes with my jeans?')).toBeVisible({ timeout: 25_000 });
  const look = page.getByRole('region', { name: 'Easy Weekend' });
  await expect(look.locator('.figure img')).toHaveCount(2);
  await expect(look.getByRole('listitem')).toHaveCount(2);
  // The picture is as wide as the text, with the pieces in one row under it.
  const [picture, text, dock] = await Promise.all([look.locator('.framed'), look.getByRole('heading'), look.getByRole('list', { name: 'Items' })].map(async (e) => (await e.boundingBox())!));
  expect([picture.x, picture.width]).toEqual([text.x, text.width]);
  expect([dock.x, dock.width]).toEqual([text.x, text.width]);
  expect(dock.y).toBeGreaterThanOrEqual(picture.y + picture.height);
  await expect(look.locator('.dock img')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/chat.png' });

  // Claude gets one sheet with every piece whole on gray, and a number above each.
  expect(sent[0].sheets).toHaveLength(1);
  expect(sent[0].itemIds).toHaveLength(3);
  const seen = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.naturalWidth, img.naturalHeight];
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const at = (px: number, py: number) => x.getImageData(px, py, 1, 1).data[0];
    const dark = (left: number) => x.getImageData(left, 0, 60, 28).data.some((v, i) => i % 4 === 0 && v < 60);
    return { size: [c.width, c.height], middles: [0, 1, 2, 3].map((i) => at(i * 224 + 112, 154)), corner: at(12, 60), numbers: [0, 1, 2, 3].map((i) => dark(i * 224)) };
  }, sent[0].sheets[0]);
  expect(seen.size).toEqual([1120, 280]);
  for (const m of seen.middles.slice(0, 3)) expect(m).toBeGreaterThan(235);
  for (const gray of [seen.middles[3], seen.corner]) expect(Math.abs(gray - 196)).toBeLessThan(6);
  expect(seen.numbers).toEqual([true, true, true, false]);

  await look.getByRole('button', { name: 'Save outfit' }).click();
  await expect(page.getByText('Outfit saved')).toBeVisible();
  await look.getByRole('link', { name: 'Open saved outfit' }).click();
  await expect(page.getByRole('heading', { name: 'Easy Weekend' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(2);
  await tab(page, 'Chat').click();

  // A problem is explained and can be tried again. Asking something else instead also works.
  await box.fill('fake:credit');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('out of credit')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => sent.length).toBe(3);
  await expect(page.getByText('out of credit')).toBeVisible();
  await box.fill('Less formal');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('You said: Less formal')).toBeVisible();
  expect(sent[3].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(sent[3].sheets).toEqual(sent[0].sheets);

  // A city picked in Settings goes along with the next message, and stays after reopening.
  expect((sent[3] as unknown as { place: unknown }).place).toBeNull();
  await openSettings(page);
  await expect(page.getByText('Outfit saved')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/settings.png', fullPage: true });
  await page.getByRole('button', { name: 'City Not set' }).click();
  await page.getByRole('textbox', { name: 'City' }).fill('Atlantis');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByText('No city found')).toBeVisible();
  await page.getByRole('textbox', { name: 'City' }).fill('Springfield, IL');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.screenshot({ path: 'test-results/city.png', fullPage: true });
  await page.getByRole('button', { name: 'Springfield, Illinois' }).click();
  await expect(page.getByRole('button', { name: 'City Springfield' })).toBeVisible();
  await tab(page, 'Chat').click();
  await box.fill('What about tomorrow?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('You said: What about tomorrow?')).toBeVisible();
  expect((sent[4] as unknown as { place: unknown }).place).toEqual({ name: 'Springfield, Illinois', latitude: 39.8, longitude: 10 });

  // The box stays above the bottom bar, and nothing touches the edges.
  await expect(page.getByRole('navigation')).toBeVisible();
  const [ask, bar] = [(await page.locator('.ask').boundingBox())!, (await page.getByRole('navigation').boundingBox())!];
  expect(Math.abs(ask.y + ask.height - bar.y)).toBeLessThanOrEqual(1);
  for (const e of await page.locator('.chat p, .chat img, .chat button, .ask textarea, .ask button').all()) {
    const r = (await e.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(16);
    expect(r.x + r.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
  }
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByText('You said')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('You said: Less formal')).toBeVisible();
  await page.getByRole('button', { name: 'New chat' }).click();
  await tab(page, 'Closet').click();
  await expect(tiles(page)).toHaveCount(3);
  await openSettings(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'City Springfield' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('worn-city')))).toEqual([]);
});

test('see photos of something the chat suggests buying', async ({ browser }) => {
  test.setTimeout(60_000);
  // The service worker would hide the made-up stores below.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 1, 'cutout'));
  await uploaded(page, 1);
  await expect(tab(page, 'Closet, 1 new')).toBeVisible();
  // Stands in for the stores' photos, a wide and a tall one. One store refuses.
  const pictures = await page.evaluate(() => [[900, 300], [300, 900]].map(([w, h]) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    const x = c.getContext('2d')!;
    x.fillStyle = 'navy';
    x.fillRect(0, 0, w, h);
    return c.toDataURL('image/jpeg').split(',')[1];
  }));
  const asked: { url: string; referer?: string }[] = [];
  await page.route(/\.example\/photos\//, (route) => {
    const url = route.request().url();
    asked.push({ url, referer: route.request().headers().referer });
    return url.includes('broken') ? route.fulfill({ status: 403 }) : route.fulfill({ contentType: 'image/jpeg', body: Buffer.from(pictures[url.includes('/1.') ? 0 : 1], 'base64') });
  });
  const searches: { search: string }[] = [];
  let fail = true;
  await page.route('**/products', (route) => {
    if (route.request().method() === 'POST') searches.push(route.request().postDataJSON());
    if (!fail || route.request().method() !== 'POST') return route.fallback();
    fail = false;
    return route.abort();
  });
  await tab(page, 'Chat').click();
  await page.getByLabel('Message', { exact: true }).fill('What should I buy? fake:buy');
  await page.getByRole('button', { name: 'Send' }).click();
  const buy = page.getByRole('region', { name: 'Navy Blazer' });
  await expect(buy.getByText('It dresses up your jeans.')).toBeVisible();
  await expect(buy.getByRole('heading', { name: 'Goes with' })).toBeVisible();
  await expect(buy.locator('button.tile')).toHaveCount(1);
  // Nothing is looked up, or paid for, before the tap. A failure can be tried again.
  expect(searches).toEqual([]);
  await buy.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/buy-before.png' });
  await buy.getByRole('button', { name: 'Show photos' }).click();
  await expect(page.locator('.toast')).toBeVisible();
  await buy.getByRole('button', { name: 'Show photos' }).click();
  // The store that refused is replaced by the next one.
  const shops = buy.locator('a.tile');
  await expect(shops).toHaveCount(3);
  await expect(shops.nth(0)).toContainText('Navy Blazer');
  await expect(shops.nth(0)).toContainText('shop.example');
  await expect(shops.nth(0)).toContainText('$120');
  await expect(shops.nth(1)).toContainText('Knit Blazer');
  await expect(shops.nth(2)).toContainText('Wool Blazer');
  await expect(shops.nth(2).locator('.price')).toHaveCount(0);
  await expect(shops.nth(0)).toHaveAttribute('href', 'https://shop.example/blazer');
  await expect(shops.nth(0)).toHaveAttribute('target', '_blank');
  await expect(shops.nth(0)).toHaveAttribute('rel', 'noreferrer');
  expect(asked.every((a) => !a.referer)).toBe(true);
  // Photos are shown whole, inside their space and away from the edges.
  await expect.poll(() => shops.locator('img').evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth))).toEqual([900, 300, 300]);
  for (const img of await shops.locator('img').all()) {
    expect(await img.evaluate((i) => getComputedStyle(i).objectFit)).toBe('contain');
    const [r, stage] = [(await img.boundingBox())!, (await img.locator('xpath=ancestor::*[contains(@class,"stage")]').boundingBox())!];
    expect(r.height).toBeGreaterThan(20);
    expect(r.x).toBeGreaterThanOrEqual(Math.max(16, stage.x - 1));
    expect(r.x + r.width).toBeLessThanOrEqual(Math.min(page.viewportSize()!.width - 16, stage.x + stage.width + 1));
    expect(r.y + r.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
  }
  await buy.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/buy.png' });
  // The photos stay after looking around, so they are not paid for twice.
  await tab(page, /Closet/).click();
  await tab(page, 'Chat').click();
  await expect(shops).toHaveCount(3);
  await expect(buy.getByRole('button', { name: 'Show photos' })).toHaveCount(0);
  expect(searches).toEqual([{ search: "men's navy blazer" }, { search: "men's navy blazer" }]);
});

test('mark an outfit as worn, say how it was, and find what is not worn yet', async ({ page, request }) => {
  test.setTimeout(60_000);
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3, 'cutout'));
  await uploaded(page, 3);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Coat' }]);
  const headers = { authorization: `Bearer ${token}` };
  const state = async () => (await request.get(`${api}/items`, { headers })).json();
  const { items } = await state();
  const id = crypto.randomUUID();
  await request.post(`${api}/outfits/save`, { headers, data: { id, name: 'Errands', itemIds: [items[0].id, items[1].id] } });
  await page.goto(`#/outfit/${id}`);
  await page.reload();
  const rate = page.getByRole('group', { name: 'How it was' });
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(rate).toHaveCount(0);
  await page.getByRole('button', { name: 'Wore this' }).click();
  await expect(page.getByText('Marked as worn today')).toBeVisible();
  await rate.getByRole('button', { name: 'Loved it' }).click();
  await expect(rate.getByRole('button', { name: 'Loved it' })).toHaveAttribute('aria-pressed', 'true');
  const worn = page.getByRole('region', { name: 'Worn' });
  await expect(worn.getByRole('button', { name: 'Today Loved it' })).toBeVisible();
  await page.screenshot({ path: 'test-results/worn.png', fullPage: true });
  // The day can be corrected, but not to one that has not happened yet.
  await page.getByRole('button', { name: 'Worn today' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Day').fill('2099-01-01');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('Day').fill('2026-12-20');
  await sheet.getByRole('button', { name: 'Fine' }).click();
  await page.screenshot({ path: 'test-results/worn-sheet.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(worn.getByRole('button', { name: 'Dec 20, 2026 Fine' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wore this' })).toBeVisible();

  await tab(page, 'Closet').click();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'Not worn yet, 1 item' }).click();
  await page.getByRole('button', { name: 'Show 1 item' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Coat, 1 photo' }).click();
  await expect(page.getByText('Not yet')).toBeVisible();
  await page.goto(`#/item/${items[0].id}`);
  await expect(page.getByText('1 time, last Dec 20, 2026')).toBeVisible();

  await page.goto(`#/outfit/${id}`);
  await worn.getByRole('button').click();
  page.once('dialog', (d) => d.accept());
  await sheet.getByRole('button', { name: 'Remove' }).click();
  await expect(worn).toHaveCount(0);
  expect((await state()).wears).toEqual([]);
});

test('learn to measure, and save the numbers', async ({ page }) => {
  await signIn(page);
  await page.goto('#/style');
  for (const [name, pictures] of [['chest', 3], ['waist', 3], ['hips', 3], ['inseam', 3]] as const) {
    await page.getByRole('button', { name: `How to measure your ${name}` }).click();
    const sheet = page.getByRole('dialog', { name: `Measure your ${name}` });
    await expect(sheet.getByRole('img')).toHaveCount(pictures);
    expect(await sheet.locator('ol li').count()).toBeGreaterThan(5);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `test-results/measure-${name}.png` });
    await sheet.getByRole('button', { name: 'Close' }).click();
  }
  const chest = page.getByRole('textbox', { name: 'Chest in inches' });
  await chest.pressSequentially('40.55in');
  await expect(chest).toHaveValue('40.5');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(chest).toHaveValue('40.5');
  await page.screenshot({ path: 'test-results/measurements.png', fullPage: true });
});

test('a photo of me loses my face on the phone, and Claude suggests how each piece fits', async ({ page, request }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 2, 'cutout'));
  await uploaded(page, 2);
  await details(request, [{ type: 'Shirt', color: 'White', fits: 'Just right' }, { type: 'Jeans', color: 'Blue' }]);
  const headers = { authorization: `Bearer ${token}` };
  const state = async () => (await request.get(`${api}/items`, { headers })).json();
  const { items } = await state();
  const id = crypto.randomUUID();
  await request.post(`${api}/outfits/save`, { headers, data: { id, name: 'Errands', itemIds: [items[0].id, items[1].id] } });
  await request.post(`${api}/wears/save`, { headers, data: { id: crypto.randomUUID(), outfitId: id, wornOn: '2026-12-20', rating: null } });
  await page.goto(`#/outfit/${id}`);
  await page.reload();
  const worn = page.getByRole('region', { name: 'Worn' });
  await worn.getByRole('button').click();
  await page.getByRole('button', { name: 'Add a photo of you' }).click();

  // A stand-in for a person: a red face over blue clothes, with and without a background.
  const [cutout, whole] = await page.evaluate(() => [false, true].map((background) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [1200, 1600];
    const x = c.getContext('2d')!;
    if (background) { x.fillStyle = '#7a7'; x.fillRect(0, 0, 1200, 1600); }
    x.fillStyle = '#f00'; x.fillRect(500, 100, 200, 220);
    x.fillStyle = '#00f'; x.fillRect(350, 330, 500, 1200);
    return c.toDataURL('image/png').split(',')[1];
  }));
  const choose = page.locator('input[aria-label="Photo of you"]');
  await choose.setInputFiles({ name: 'whole.png', mimeType: 'image/png', buffer: Buffer.from(whole, 'base64') });
  await expect(page.getByRole('alert')).toContainText('still has its background');
  // Pasting takes the same cutout the iPhone copies.
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.evaluate((b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{ types: ['image/png'], getType: async () => blob }] } });
  }, cutout);
  await page.getByRole('button', { name: 'Paste' }).click();
  const line = page.getByRole('slider', { name: 'Line' });
  await expect(line).toBeVisible();
  const cutter = (await page.locator('.cutter').boundingBox())!;
  await page.mouse.move(cutter.x + 40, cutter.y + 10);
  await page.mouse.down();
  await page.mouse.move(cutter.x + 40, cutter.y + cutter.height * 0.25, { steps: 4 });
  await page.mouse.up();
  await expect(line).toHaveAttribute('aria-valuenow', '25');
  await page.screenshot({ path: 'test-results/face-line.png' });
  // Nothing leaves the phone before the line is accepted.
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Delete above the line' }).click();
  const ask = page.getByRole('button', { name: 'How does this fit?' });
  await expect(ask).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/worn-photo.png' });

  // Every stored file is free of the face, also in the colors behind the see-through parts.
  const { wears } = await state();
  expect(wears[0].photo.width).toBe(1200);
  expect(Math.abs(wears[0].photo.height - 1200)).toBeLessThan(12);
  const links = await (await request.get(`${api}/photos/${wears[0].photo.id}/url`, { headers })).json() as Record<string, string>;
  expect(Object.values(links).every(Boolean)).toBe(true);
  for (const url of [links.url, links.thumbUrl]) {
    const file = await (await request.get(url)).body();
    const seen = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [img.naturalWidth, img.naturalHeight];
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0);
      const { data } = x.getImageData(0, 0, c.width, c.height);
      let [red, blue] = [0, 0];
      for (let i = 0; i < data.length; i += 4) { if (data[i] > 170 && data[i + 1] < 90 && data[i + 2] < 90) red++; if (data[i + 2] > 200 && data[i] < 60) blue++; }
      return { red, blue: blue > 1000 };
    }, file.toString('base64'));
    expect(seen).toEqual({ red: 0, blue: true });
  }

  // Claude sees the photo and which pieces are in it. What it says is saved only with a tap.
  const chats: { messages: { photo?: string; itemIds?: string[] }[] }[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/chat') && r.method() === 'POST') chats.push(r.postDataJSON()); });
  await ask.click();
  const offer = page.getByRole('group', { name: 'How White shirt fits' });
  await expect(offer).toContainText('Too big: sleeves and length');
  await expect(offer).toContainText('Now: Just right');
  expect(chats[0].messages[0].itemIds).toEqual([items[0].id, items[1].id]);
  expect(chats[0].messages[0].photo).toBeTruthy();
  expect((await state()).items[0].fits).toBe('Just right');
  await offer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/chat-fits.png' });
  await offer.getByRole('button', { name: 'Save' }).click();
  await expect(offer.getByText('Saved')).toBeVisible();
  await page.goto(`#/item/${items[0].id}`);
  await expect(page.getByText('Too big: sleeves and length')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('group', { name: 'Where' }).getByRole('button', { name: 'Length' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Fits me' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/fits-me.png' });
  await page.getByRole('button', { name: 'Just right' }).click();
  await expect(page.getByRole('group', { name: 'Where' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('definition').filter({ hasText: 'Just right' })).toBeVisible();

  // Deleting the outfit says what else goes, and takes the photo with it.
  await page.goto(`#/outfit/${id}`);
  page.once('dialog', (d) => { expect(d.message()).toContain('Photos of you in it are deleted too'); void d.accept(); });
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await request.get(links.url)).status()).toBe(404);
});

test('ask for today, around one piece, and about a photo, and keep a wish', async ({ browser, request }) => {
  test.setTimeout(90_000);
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 2, 'cutout'));
  await uploaded(page, 2);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }]);
  await page.goto('');
  await page.reload();
  type Sent = { itemIds: string[]; messages: { role: string; text: string; photo?: string | null; itemId?: string }[] };
  const sent: Sent[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/chat') && r.method() === 'POST') sent.push(r.postDataJSON()); });

  // One tap from the outfits page. The answer can be worn right away.
  await tab(page, 'Outfits').click();
  await expect(page.getByRole('button', { name: 'Today’s outfit' })).toBeVisible();
  await page.screenshot({ path: 'test-results/outfits-today.png' });
  await page.getByRole('button', { name: 'Today’s outfit' }).click();
  await expect(page.getByText('You said: What should I wear today? Pick 2 or 3 outfits.')).toBeVisible();
  const look = page.getByRole('region', { name: 'Easy Weekend' });
  await page.waitForTimeout(500);
  await look.getByRole('button', { name: 'Wore this' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/chat-wore.png' });
  await look.getByRole('button', { name: 'Wore this' }).click();
  await expect(page.getByRole('heading', { name: 'Easy Weekend' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Worn today' })).toBeVisible();

  // Around one piece. Claude is told exactly which one, and the question is brought into view.
  await tab(page, 'Closet').click();
  await page.getByRole('button', { name: 'Blue jeans, 1 photo' }).click();
  await expect(page.getByRole('button', { name: 'Build around this' })).toBeVisible();
  await page.screenshot({ path: 'test-results/around.png', fullPage: true });
  const jeans = page.url().split('/').pop();
  await page.getByRole('button', { name: 'Build around this' }).click();
  await expect(page.getByText('You said: Build outfits around my blue jeans')).toBeVisible();
  expect(sent[1].messages.at(-1)).toMatchObject({ text: 'Build outfits around my blue jeans', itemIds: [jeans] });
  await expect(page.locator('.asked').last()).toBeInViewport();
  await expect(page.locator('.asked').last().locator('.stage img')).toBeVisible();

  // A photo waits above the box and can be taken away. Without words it asks whether to buy it.
  const camera = page.getByLabel('Photo to ask about');
  const [file] = await photos(page, 1);
  const send = page.getByRole('button', { name: 'Send' });
  await camera.setInputFiles(file);
  await expect(page.getByAltText('Photo to send')).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(send).toBeDisabled();
  await camera.setInputFiles(file);
  await expect(send).toBeEnabled();
  await page.screenshot({ path: 'test-results/chat-photo.png' });
  const [ask, bar] = [(await page.locator('.ask').boundingBox())!, (await page.getByRole('navigation').boundingBox())!];
  expect(Math.abs(ask.y + ask.height - bar.y)).toBeLessThanOrEqual(1);
  await send.click();
  await expect(page.getByText('You said: Should I buy this?')).toBeVisible();
  await expect(page.getByAltText('Photo to send')).toHaveCount(0);
  await expect(page.locator('.asked').last().getByAltText('Your photo')).toBeVisible();
  const size = await page.locator('.asked').last().locator('img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]);
  expect(size).toEqual([840, 1120]);
  // Only the newest photos are sent again.
  for (let n = 0; n < 3; n++) {
    await camera.setInputFiles(file);
    await page.getByLabel('Message', { exact: true }).fill(`Photo ${n}`);
    await send.click();
    await expect(page.getByText(`You said: Photo ${n}`)).toBeVisible();
  }
  expect(sent.at(-1)!.messages.filter((m) => m.role === 'user').map((m) => !!m.photo)).toEqual([false, false, false, true, true, true]);

  // A wish outlives the chat, with the photos found for it, which are not paid for twice.
  const pixel = Buffer.from(sent.at(-1)!.messages.at(-1)!.photo!, 'base64');
  let searches = 0;
  page.on('request', (r) => { if (r.url().endsWith('/products') && r.method() === 'POST') searches++; });
  await page.route(/\.example\/photos\//, (r) => (r.request().url().includes('broken') ? r.fulfill({ status: 403 }) : r.fulfill({ contentType: 'image/jpeg', body: pixel })));
  await page.getByLabel('Message', { exact: true }).fill('fake:buy');
  await send.click();
  const buy = page.getByRole('region', { name: 'Navy Blazer' });
  await buy.getByRole('button', { name: 'Add to wish list' }).click();
  await expect(buy.getByRole('link', { name: 'Open wish list' })).toBeVisible();
  await buy.getByRole('button', { name: 'Show photos' }).click();
  await expect(buy.locator('a.tile')).toHaveCount(3);
  await expect.poll(async () => (await (await request.get(`${api}/items`, { headers: { authorization: `Bearer ${token}` } })).json()).wishes[0].products?.length).toBe(4);
  await buy.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/chat-wish.png' });
  await page.reload();
  await openSettings(page);
  await page.getByRole('link', { name: 'Wish list 1' }).click();
  await expect(page.getByRole('heading', { name: 'Wish list' })).toBeVisible();
  await expect(buy.locator('a.tile')).toHaveCount(3);
  await expect(buy.getByRole('button', { name: 'Show photos' })).toHaveCount(0);
  expect(searches).toBe(1);
  await page.screenshot({ path: 'test-results/wishes.png', fullPage: true });
  for (const e of await page.locator('.wishes .stage, .wishes button').all()) {
    const r = (await e.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(16);
    expect(r.x + r.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
  }
  await buy.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Your wish list is empty.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(buy.locator('a.tile')).toHaveCount(3);
});

test('say that an outfit from the chat is not for me, and why', async ({ page, request }) => {
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3, 'cutout'));
  await uploaded(page, 3);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Hat' }]);
  const headers = { authorization: `Bearer ${token}` };
  const state = async () => (await request.get(`${api}/items`, { headers })).json();
  const kept = async () => (await state()).dislikes.map((d: { reason: string | null; itemIds: string[] }) => [d.reason, d.itemIds.length]);
  await page.goto('#/chat');
  await page.reload();
  const say = async (text: string) => { await page.getByLabel('Message', { exact: true }).fill(text); await page.getByRole('button', { name: 'Send' }).click(); };
  await say('hello');
  const look = page.getByRole('region', { name: 'Easy Weekend' });
  await expect(look.getByRole('button', { name: 'Save outfit' })).toBeVisible();
  await look.getByRole('button', { name: 'Not for me' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/not-before.png' });
  // One tap is enough. Why is optional, and can be changed, taken back, or typed.
  await look.getByRole('button', { name: 'Not for me' }).click();
  const why = look.getByRole('group', { name: 'Why not' });
  await expect(why).toBeVisible();
  await expect(look.getByRole('button', { name: 'Save outfit' })).toHaveCount(0);
  expect(await kept()).toEqual([[null, 2]]);
  const clash = why.getByRole('button', { name: 'Colors clash' });
  await clash.click();
  await expect(clash).toHaveAttribute('aria-pressed', 'true');
  expect(await kept()).toEqual([['Colors clash', 2]]);
  await why.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/not-after.png' });
  await clash.click();
  await expect(clash).toHaveAttribute('aria-pressed', 'false');
  expect(await kept()).toEqual([[null, 2]]);
  await why.getByLabel('Another reason').fill('Brown with black');
  await why.getByRole('button', { name: 'Save' }).click();
  await expect(why.getByRole('button', { name: 'Save' })).toHaveCount(0);
  expect(await kept()).toEqual([['Brown with black', 2]]);

  // Settings lists it, and it can be removed and brought back.
  await openSettings(page);
  await page.getByRole('link', { name: 'Disliked outfits 1' }).click();
  await expect(page.getByRole('heading', { name: 'Disliked outfits' })).toBeVisible();
  await expect(look.getByText('Brown with black')).toBeVisible();
  await expect(look.locator('.figure img')).toHaveCount(2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/dislikes.png' });
  await look.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No disliked outfits.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(look.getByText('Brown with black')).toBeVisible();

  // Undo in the chat brings the buttons back.
  await tab(page, 'Chat').click();
  await why.getByRole('button', { name: 'Undo' }).click();
  await expect(look.getByRole('button', { name: 'Save outfit' })).toBeVisible();
  expect(await kept()).toEqual([]);

  // A day of a trip that is turned down is not saved with the trip.
  await say('fake:trip Rome Italy 2027-05-03 2027-05-09');
  const end = page.getByRole('region', { name: 'Trip to Rome' });
  await expect(end).toBeVisible();
  await look.last().getByRole('button', { name: 'Not for me' }).click();
  await expect(why).toBeVisible();
  await end.getByRole('button', { name: 'Save trip' }).click();
  await expect(page.getByText('Trip saved')).toBeVisible();
  const { trips, outfits } = await state();
  expect([trips[0].outfitIds, outfits]).toEqual([[], []]);
});

test('outfits with pieces I do not own are drawn, saved as ideas, and become outfits', async ({ browser, request }) => {
  test.setTimeout(90_000);
  // The service worker would hide the made-up store below.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await page.route(/\.example\/photos\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40"><rect width="30" height="40" fill="navy"/></svg>' }));
  let searches = 0;
  page.on('request', (r) => { if (r.url().endsWith('/products') && r.method() === 'POST') searches++; });
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3, 'cutout'));
  await uploaded(page, 3);
  await details(request, [{ type: 'Shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Shoes', color: 'Brown' }]);
  const headers = { authorization: `Bearer ${token}` };
  const state = async () => (await request.get(`${api}/items`, { headers })).json();
  await page.goto('#/ideas');
  await page.reload();
  await expect(page.getByText('No ideas yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New ideas' })).toBeVisible();
  await tab(page, 'Chat').click();
  await page.getByLabel('Message', { exact: true }).fill('fake:ideas');
  await page.getByRole('button', { name: 'Send' }).click();
  const look = page.getByRole('region', { name: 'New Shirt' });
  await expect(look.getByLabel('Light Blue Oxford Shirt, not owned')).toBeVisible();
  // The drawn shirt and the real jeans are in one picture. It cannot be worn yet.
  await expect(look.locator('.figure > span')).toHaveCount(2);
  await expect(look.locator('.figure img[src^="data:image/svg"]')).toHaveCount(1);
  await expect(look.getByRole('button', { name: 'Wore this' })).toHaveCount(0);
  await look.scrollIntoViewIfNeeded();
  await look.evaluate((e) => e.scrollIntoView());
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/idea-chat.png' });
  const all = page.getByRole('region', { name: 'All New' });
  await expect(all.locator('.figure > span')).toHaveCount(4);
  await all.getByRole('button', { name: 'Jacket off' }).click();
  await expect(all.locator('.figure > span')).toHaveCount(3);
  await all.getByRole('button', { name: 'Jacket on' }).click();
  await all.evaluate((e) => e.scrollIntoView());
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/idea-new.png' });

  await look.getByRole('button', { name: 'Save idea' }).click();
  await expect(page.getByText('Idea saved')).toBeVisible();
  const piece = look.getByRole('region', { name: 'Light Blue Oxford Shirt' });
  await piece.getByRole('button', { name: 'Add to wish list' }).click();
  await expect(piece.getByRole('link', { name: 'Open wish list' })).toBeVisible();
  expect((await state()).wishes).toMatchObject([{ name: 'Light Blue Oxford Shirt', search: "men's light blue oxford shirt" }]);
  // Photos found once are kept with the idea and the wish.
  await piece.getByRole('button', { name: 'Show photos' }).click();
  await expect(piece.locator('a.tile')).toHaveCount(3);
  await expect.poll(async () => { const s = await state(); return [s.ideas[0].unowned[0].products?.length > 0, s.wishes[0].products?.length > 0]; }).toEqual([true, true]);
  await look.getByRole('link', { name: 'Open saved idea' }).click();
  await expect(page.getByRole('heading', { name: 'New Shirt' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Light Blue Oxford Shirt' }).locator('a.tile')).toHaveCount(3);
  expect(searches).toBe(1);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/idea.png', fullPage: true });
  await tab(page, 'Outfits').click();
  await page.getByRole('link', { name: 'Ideas, 1' }).click();
  await expect(page.getByRole('button', { name: 'New Shirt, 1 not owned' })).toBeVisible();
  await expect(page.locator('.figure > span')).toHaveCount(2);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/ideas.png' });

  // Tapping the drawn piece picks the real one. Only shirts are shown at first.
  await page.getByRole('button', { name: 'New Shirt, 1 not owned' }).click();
  await page.getByRole('button', { name: 'Light Blue Oxford Shirt, not owned' }).click();
  await expect(page.getByRole('heading', { name: 'Light Blue Oxford Shirt' })).toBeVisible();
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await tiles(page).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Now an outfit')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New Shirt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wore this' })).toBeVisible();
  const { ideas, outfits, items } = await state();
  expect(ideas).toEqual([]);
  expect(outfits).toMatchObject([{ name: 'New Shirt', itemIds: [items[1].id, items[0].id] }]);

  // An outfit of only drawn pieces can be turned down, and is listed with its picture.
  await tab(page, 'Chat').click();
  await expect(look.getByRole('link', { name: 'Open saved outfit' })).toBeVisible();
  await all.getByRole('button', { name: 'Not for me' }).click();
  await all.getByRole('button', { name: 'Too dressy' }).click();
  await expect(all.getByRole('button', { name: 'Show photos' })).toHaveCount(0);
  await page.goto('#/dislikes');
  await expect(all.locator('.figure > span')).toHaveCount(4);
});

test('plan a trip in the chat, save it, and add to it', async ({ browser, request }) => {
  // The service worker would answer before the made-up error below could.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 3, 'cutout'));
  await uploaded(page, 3);
  await details(request, [{ type: 'T-shirt', color: 'White' }, { type: 'Jeans', color: 'Blue' }, { type: 'Hat' }]);
  await page.goto('');
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);
  await tab(page, 'Chat').click();
  const say = async (text: string) => { await page.getByLabel('Message', { exact: true }).fill(text); await page.getByRole('button', { name: 'Send' }).click(); };
  await say('fake:trip Rome Italy 2027-05-03 2027-05-09');
  const end = page.getByRole('region', { name: 'Trip to Rome' });
  await expect(page.getByRole('heading', { name: /Rome.*May 3.*9, 2027/ })).toBeVisible();
  await expect(end.getByRole('button', { name: 'Hat, 1 photo' })).toBeVisible();
  // One button saves everything.
  await expect(page.getByRole('button', { name: 'Save outfit' })).toHaveCount(0);
  await expect(page.locator('.look .tile img')).toHaveCount(1);
  await expect(page.locator('.look .figure img')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/chat-trip.png', fullPage: true });
  // If saving fails halfway, trying again finishes it without copies.
  await page.route('**/trips/save', (r) => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { error: 'No luck' } }), { times: 1 });
  await end.getByRole('button', { name: 'Save trip' }).click();
  await expect(page.getByText('No luck')).toBeVisible();
  await end.getByRole('button', { name: 'Save trip' }).click();
  await end.getByRole('link', { name: 'Open saved trip' }).click();
  await expect(page.getByRole('heading', { name: 'Rome' })).toBeVisible();
  await expect(page.getByText(/May 3.*9, 2027/)).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(3);
  await page.getByRole('checkbox', { name: 'Hat' }).check();
  await expect(page.getByText('1 of 3')).toBeVisible();
  await page.waitForTimeout(700);

  // Planning more for the same trip adds to it. Nothing in it is lost, and what is packed stays packed.
  await tab(page, 'Chat').click();
  await say('fake:trip Rome Italy 2027-05-03 2027-05-09');
  await page.getByRole('button', { name: 'Add to saved trip' }).click();
  await expect(page.getByText('Added to trip')).toBeVisible();
  const { trips, outfits } = await (await request.get(`${api}/items`, { headers: { authorization: `Bearer ${token}` } })).json();
  expect(trips).toHaveLength(1);
  expect(outfits).toHaveLength(2);
  expect(trips[0].outfitIds).toHaveLength(2);
  expect([trips[0].itemIds.length, trips[0].packedIds.length]).toEqual([1, 1]);
});

test('say what I like in My style, and the chat uses it', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const files = await photos(page, 4);
  await pick(page).setInputFiles(files.slice(0, 1));
  await uploaded(page, 1);
  await openSettings(page);
  await page.getByRole('link', { name: 'My style' }).click();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await page.getByLabel('Feet').fill('5');
  await page.getByLabel('Inches', { exact: true }).fill('10');
  await page.getByLabel('Preferences').fill('Relaxed fits\n'.repeat(9));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Feet')).toHaveValue('');
  await page.getByLabel('Feet').fill('5');
  await page.getByLabel('Inches', { exact: true }).fill('10');
  // Letters are ignored, and one box can be filled without the other.
  await page.getByRole('textbox', { name: 'Waist', exact: true }).pressSequentially('3x2');
  // Each box opens the right keyboard and only takes what makes sense in it.
  const boxes: [string, string, string, string][] = [['Weight', 'numeric', '16a5.', '165'], ['Shoe size', 'decimal', '10.55', '10.5'], ['Inches', 'decimal', '99', '9'], ['Inseam', 'numeric', '3000', '30']];
  for (const [name, keyboard, typed, taken] of boxes) {
    const box = page.getByRole('textbox', { name, exact: true });
    await expect(box).toHaveAttribute('inputmode', keyboard);
    await box.fill('');
    await box.pressSequentially(typed);
    await expect(box).toHaveValue(taken);
  }
  await page.getByLabel('Inches', { exact: true }).fill('10');
  await page.getByRole('textbox', { name: 'Inseam', exact: true }).fill('');
  await page.getByLabel('Top size').selectOption('L');
  await page.getByLabel('Preferences').fill('Relaxed fits');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(page.getByRole('navigation')).toBeVisible();

  // A photo that is also in the closet can be added. It does not become clothing.
  const choose = async (list: typeof files) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Add outfit photos' }).click();
    await (await chooser).setFiles(list);
  };
  await choose(files);
  await expect(page.getByText('4 of 60')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.tile img')).toHaveCount(4);
  await choose(files.slice(0, 1));
  await expect(page.getByText('1 photo was already here.')).toBeVisible();
  await tiles(page).first().click();
  await page.getByLabel('What I like').fill('The long coat');
  await expect(page.locator('dialog img')).toBeVisible();
  await page.screenshot({ path: 'test-results/look.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Feet')).toHaveValue('5');
  await expect(page.getByLabel('Inches', { exact: true })).toHaveValue('10');
  await expect(page.getByRole('textbox', { name: 'Waist', exact: true })).toHaveValue('32');
  await expect(page.getByLabel('Top size')).toHaveValue('L');
  await expect(page.getByRole('textbox', { name: 'Inseam', exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Inseam', exact: true }).fill('30');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  const { style } = await (await page.request.get(`${api}/items`, { headers: { authorization: `Bearer ${token}` } })).json();
  expect([style.height, style.bottoms, style.weight, style.shoes, style.tops]).toEqual(['5 ft 10 in', '32 waist, 30 inseam', '165 lb', '10.5', 'L']);
  // Weight typed before it had a unit is still shown, and is not marked as changed.
  await page.request.post(`${api}/style`, { headers: { authorization: `Bearer ${token}` }, data: { weight: '170' } });
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Weight' })).toHaveValue('170');
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'The long coat' })).toBeVisible();
  await expect(page.locator('.tile img')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/style.png', fullPage: true });
  for (const e of await page.locator('main input:not([hidden]), main textarea, .tile, .row button').all()) {
    const r = (await e.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(16);
    expect(r.x + r.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
  }

  // Group two photos, look at the group, add a photo to a second one, and rename.
  const chips = page.getByRole('group', { name: 'Groups' });
  await page.getByRole('button', { name: 'Group photos' }).click();
  await tiles(page).nth(0).click();
  await tiles(page).nth(1).click();
  await page.getByRole('button', { name: 'Add to group (2)' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Summer outfits');
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('2 photos added to Summer outfits')).toBeVisible();
  await expect(chips.getByRole('button')).toHaveText(['All4', 'Summer outfits2', 'No group2']);
  await page.screenshot({ path: 'test-results/groups.png', fullPage: true });
  await chips.getByRole('button', { name: 'Summer outfits' }).click();
  await expect(tiles(page)).toHaveCount(2);
  await tiles(page).first().click();
  await page.getByLabel('New group').fill('Fancy');
  await expect(page.locator('dialog img')).toBeVisible();
  await page.getByLabel('New group').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/look-groups.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(chips.getByRole('button', { name: 'Fancy 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Rename group' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Summer');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(chips.getByRole('button', { name: 'Summer 2' })).toHaveAttribute('aria-pressed', 'true');
  // Deleting a group keeps its photos.
  await chips.getByRole('button', { name: 'Fancy' }).click();
  page.once('dialog', (d) => { expect(d.message()).toContain('Its photos stay'); void d.accept(); });
  await page.getByRole('button', { name: 'Delete group' }).click();
  await expect(chips.getByRole('button')).toHaveText(['All4', 'Summer2', 'No group2']);
  await expect(tiles(page)).toHaveCount(4);

  // Claude gets the photos on one sheet, and what it offers to remember is only saved after a tap.
  await tab(page, 'Chat').click();
  const sent: { sheets: string[]; lookIds: string[]; lookSheets: string[] }[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/chat') && r.method() === 'POST') sent.push(r.postDataJSON()); });
  await page.getByLabel('Message', { exact: true }).fill('No yellow fake:remember');
  await page.getByRole('button', { name: 'Send' }).click();
  const offer = page.getByRole('group', { name: 'Add to My style' });
  await expect(offer.getByText('I never wear yellow')).toBeVisible();
  expect([sent[0].sheets.length, sent[0].lookIds.length, sent[0].lookSheets.length]).toEqual([1, 4, 1]);
  const seen = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.naturalWidth, img.naturalHeight];
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    return { size: [c.width, c.height], middle: [...x.getImageData(186, 290, 1, 1).data].slice(0, 3), corner: x.getImageData(9, 40, 1, 1).data[0] };
  }, sent[0].lookSheets[0]);
  expect(seen.size).toEqual([1119, 1120]);
  expect(Math.min(...seen.middle)).toBeGreaterThan(235);
  expect(Math.abs(seen.corner - 196)).toBeLessThan(6);
  await offer.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/remember.png' });
  await offer.getByRole('button', { name: 'Add to My style' }).click();
  await expect(page.getByText('Added to My style')).toBeVisible();
  await offer.getByRole('link', { name: 'My style' }).click();
  await expect(page.getByLabel('Preferences')).toHaveValue('Relaxed fits\nI never wear yellow');

  // Deleting asks first. The one in the closet stays.
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'The long coat' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('3 of 60')).toBeVisible();
  await tab(page, /Closet/).click();
  await page.getByRole('link', { name: 'to review' }).click();
  await expect(tiles(page)).toHaveCount(1);
});

test('the closet opens without a connection, view only', async ({ request, baseURL }, info) => {
  // Simulated private browsing, the default here, forgets saved photos on reload. A normal profile does not.
  const open = () => webkit.launchPersistentContext(info.outputPath('profile'), { ...devices['iPhone 15'], baseURL });
  let context = await open();
  let page = await context.newPage();
  await signIn(page);
  await pick(page).setInputFiles(await photos(page, 2));
  await uploaded(page, 2);
  await details(request, [{ type: 'Shirt', color: 'Red' }, { type: 'Coat' }]);
  await page.goto('');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Red shirt, 1 photo' })).toBeVisible();
  // Wait for the up-to-date closet to be saved on the phone.
  await expect.poll(() => page.evaluate(async () => {
    const hit = await caches.match('/Worn/test/photo-cache/closet');
    return hit ? (await hit.json()).items.filter((i: { type: string | null }) => i.type).length : 0;
  })).toBe(2);
  await expect.poll(() => page.evaluate(async () => {
    const all = await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)));
    return all.flat().filter((u) => u.endsWith('/color')).length;
  })).toBe(2);
  // Close the app completely, then open it with no connection.
  await context.close();
  context = await open();
  await context.setOffline(true);
  page = await context.newPage();
  await page.goto('');
  await expect(page.getByText('Offline, view only')).toBeVisible();
  await expect(page.locator('.tile img')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Select' })).toHaveCount(0);
  await page.getByRole('searchbox').fill('red');
  await tiles(page).click();
  await expect(page.getByRole('heading', { name: 'Red shirt' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit|Delete|Archive|Photos$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open full size photo' }).click();
  await expect(page.locator('.zoom img')).toBeVisible();
  await context.setOffline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.getByRole('button', { name: 'Close photo' }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await context.close();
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
