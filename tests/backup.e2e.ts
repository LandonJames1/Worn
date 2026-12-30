import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

// Backs up the dev area through the app, restores it into a separate empty area, and compares everything.
const BUILT_FOR = process.env.VITE_API_URL!;
const DEV = process.env.WORN_DEV_URL!;
const EMPTY = process.env.WORN_RESTORE_URL!;
type Saved = { items: { id: string; name: string | null; photos: { id: string }[] }[]; outfits: { id: string }[]; trips: { id: string }[]; wears: { id: string; photo: { id: string } | null }[]; wishes: { id: string }[]; dislikes: { id: string }[]; ideas: { id: string }[]; style: object; looks: { id: string; note: string | null }[] };
const NO_STYLE = { height: null, weight: null, build: null, tops: null, bottoms: null, shoes: null, chest: null, waist: null, hips: null, inseam: null, preferences: null };

async function helper(request: APIRequestContext, base: string) {
  let token = '';
  await expect.poll(async () => {
    const res = await request.post(`${base}/sign-in`, { data: { email: process.env.WORN_EMAIL, password: process.env.WORN_PASSWORD } });
    token = (await res.json()).token ?? '';
    return res.status();
  }, { timeout: 20_000, intervals: [3000] }).toBe(200);
  const headers = { authorization: `Bearer ${token}` };
  const get = async (path: string) => (await request.get(base + path, { headers })).json();
  const post = async (path: string, data: unknown) => {
    const res = await request.post(base + path, { headers, data });
    expect(res.ok(), path).toBe(true);
    return res.json();
  };
  const saved = async (): Promise<Saved> => { const { items, outfits, trips, wears, wishes, dislikes, ideas, style, looks } = await get('/export'); return { items, outfits, trips, wears, wishes, dislikes, ideas, style, looks }; };
  return {
    get, post, saved,
    empty: async () => {
      const { items, outfits, trips, wears, wishes, dislikes, ideas, looks } = await saved();
      await post('/style', NO_STYLE);
      if (looks.length) await post('/delete', { photoIds: looks.map((l) => l.id) });
      for (const { id } of outfits) await post('/outfits/delete', { id });
      for (const { id } of trips) await post('/trips/delete', { id });
      for (const { id } of wears) await post('/wears/delete', { id });
      for (const { id } of wishes) await post('/wishes/delete', { id });
      for (const { id } of dislikes) await post('/dislikes/delete', { id });
      for (const { id } of ideas) await post('/ideas/delete', { id });
      if (items.length) await post('/delete', { itemIds: items.map((i) => i.id) });
      expect(await saved()).toEqual({ items: [], outfits: [], trips: [], wears: [], wishes: [], dislikes: [], ideas: [], style: NO_STYLE, looks: [] });
    },
    // A fingerprint of every stored file, so a single changed byte shows up.
    files: async () => Object.fromEntries(await Promise.all((await saved().then((s) => [...s.items.flatMap((i) => i.photos), ...s.looks, ...s.wears.flatMap((w) => w.photo ?? [])])).map(async ({ id }) => {
      const links = Object.entries(await get(`/photos/${id}/url`) as Record<string, string | null>);
      return [id, await Promise.all(links.map(async ([k, url]) => {
        if (!url) return `${k} none`;
        const res = await request.get(url);
        expect(res.status()).toBe(200);
        return `${k} ${res.headers()['content-type']} ${createHash('sha256').update(await res.body()).digest('hex')}`;
      }))];
    }))),
  };
}

async function open(page: Page, base: string) {
  // The same app, pointed at the other area.
  if (base !== BUILT_FOR) await page.route(`${BUILT_FOR}/**`, (r) => r.continue({ url: r.request().url().replace(BUILT_FOR, base) }));
  await page.goto('');
  await page.getByLabel('Email').fill(process.env.WORN_EMAIL!);
  await page.getByLabel('Password').fill(process.env.WORN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
}

test('a backup restores everything into an empty area, exactly', async ({ browser, request }, info) => {
  test.setTimeout(100_000);
  const [dev, copy] = await Promise.all([helper(request, DEV), helper(request, EMPTY)]);
  await Promise.all([dev.empty(), copy.empty()]);

  // A closet with some of everything.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await open(page, DEV);
  const pictures = await page.evaluate(() => Array.from({ length: 8 }, (_, i) => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1200;
    const x = c.getContext('2d')!;
    if (i % 2) { x.fillStyle = `hsl(${i * 40} 60% 50%)`; x.fillRect(0, 0, 900, 1200); }
    x.fillStyle = '#eee';
    x.fillRect(200, 200 + i, 500, 700);
    return c.toDataURL('image/png').split(',')[1];
  }));
  await page.locator('input[accept="image/*"]').setInputFiles(pictures.map((b, i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') })));
  await expect(page.getByText('8 of 8 photos uploaded')).toBeVisible({ timeout: 40_000 });
  const ids = (await dev.saved()).items.map((i) => i.id);
  await dev.post('/items/details', { itemIds: [ids[0]], set: { name: "Dad's “old” jacket, café 🧥", type: 'Jacket', fit: 'Boxy', fits: 'Too big', spots: 'Shoulders, Sleeves', color: 'Brown, Tan', pattern: 'Plaid', brand: 'Gap', size: 'M', material: '100% wool' } });
  await dev.post('/items/details', { itemIds: [ids[1], ids[2]], set: { type: 'Shirt', sleeves: 'Long sleeve' } });
  await dev.post('/items/group', { itemIds: ids.slice(0, 3) });
  await dev.post('/items/archive', { itemIds: [ids[3]], archived: true });
  const grouped = (await dev.saved()).items.find((i) => i.id === ids[0])!;
  await dev.post(`/photos/${grouped.photos[1].id}/main`, {});
  await dev.post(`/photos/${grouped.photos[2].id}/kind`, { kind: 'label' });
  await dev.post(`/photos/${grouped.photos[0].id}/kind`, { kind: 'open' });
  const [outfit, trip] = [crypto.randomUUID(), crypto.randomUUID()];
  await dev.post('/outfits/save', { id: outfit, name: 'Première', itemIds: [ids[4], ids[0]] });
  await dev.post('/trips/save', { id: trip, destination: 'Québec', startDate: '2027-01-02', endDate: null, outfitIds: [outfit], itemIds: [ids[3], ids[5]] });
  await dev.post('/trips/pack', { id: trip, itemId: ids[0], packed: true });
  const unowned = () => ({ id: crypto.randomUUID(), name: 'Café Shirt', type: 'Shirt', color: 'Blue', sleeves: 'Long sleeve', search: 'blue shirt', products: [{ name: 'B', store: 's.example', price: '$5', url: 'https://s.example/b', photo: 'https://s.example/b.jpg' }] });
  // Worn twice. The outfit of one of them was deleted since.
  const gone = crypto.randomUUID();
  await dev.post('/outfits/save', { id: gone, name: 'Old one', itemIds: [ids[5]] });
  await dev.post('/wears/save', { id: crypto.randomUUID(), outfitId: gone, wornOn: '2026-12-01', rating: 'fine' });
  await dev.post('/wears/save', { id: crypto.randomUUID(), outfitId: outfit, wornOn: '2026-12-24', rating: null });
  await dev.post('/outfits/delete', { id: gone });
  await dev.post('/wishes/save', { id: crypto.randomUUID(), name: 'Navy Blazer', note: 'For dinners', search: 'navy blazer', itemIds: [ids[4]], products: [{ name: 'B', store: 's.example', price: null, url: 'https://s.example/b', photo: 'https://s.example/b.jpg' }] });
  await dev.post('/dislikes/save', { id: crypto.randomUUID(), name: 'Clash', reason: 'Brown & “black” 🙈', itemIds: [ids[5], ids[0]], missing: 1, unowned: [unowned()] });
  await dev.post('/ideas/save', { id: crypto.randomUUID(), name: 'Été', note: 'With “blue”', itemIds: [ids[4]], unowned: [unowned(), { ...unowned(), type: 'Hat', sleeves: null }] });
  // My style, with a photo that is also in the closet.
  await dev.post('/style', { height: '5′10″', chest: '40.5 in', preferences: 'Relaxed fits\nNo “skinny” jeans' });
  await page.goto('#/style');
  const liked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add outfit photos' }).click();
  await (await liked).setFiles([1, 2].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: Buffer.from(pictures[n], 'base64') })));
  await expect(page.getByText('2 of 60')).toBeVisible({ timeout: 20_000 });
  await dev.post('/looks/note', { id: (await dev.saved()).looks[0].id, note: 'The café look', groups: ['Été', 'Fancy'] });
  // A photo of what was worn, with its shape.
  await page.goto(`#/outfit/${outfit}`);
  await page.reload();
  await page.getByRole('region', { name: 'Worn' }).getByRole('button').click();
  await page.getByRole('button', { name: 'Add a photo of you' }).click();
  await page.getByLabel('Photo of you', { exact: true }).last().setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(pictures[2], 'base64') });
  await page.getByRole('button', { name: 'Delete above the line' }).click();
  await expect(page.getByRole('button', { name: 'Delete photo' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  // Replace a photo through the app, so an earlier photo is part of the backup too.
  await page.goto('#/review');
  await page.reload();
  await page.getByRole('link', { name: 'Look closer' }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Photos', exact: true }).click();
  await page.getByRole('button', { name: 'Replace this photo' }).click();
  await (await chooser).setFiles({ name: 'new.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from(pictures[0], 'base64'), Buffer.from('new')]) });
  await expect(page.getByText('Photo replaced')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Make a backup' }).click();
  await expect(page.getByText('Backup ready: 6 items, 12 photos')).toBeVisible({ timeout: 40_000 });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save backup file' }).click();
  const file = info.outputPath('backup.zip');
  await (await download).saveAs(file);
  await expect(page.getByText(/^Last saved/)).toBeVisible();
  const [before, beforeFiles] = [await dev.saved(), await dev.files()];
  expect(before.items).toHaveLength(6);
  expect(before.looks).toHaveLength(2);
  expect(before.style).toMatchObject({ height: '5′10″', shoes: null });
  expect(before.outfits).toMatchObject([{ name: 'Première', itemIds: [ids[4], ids[0]] }]);
  expect(before.wears).toMatchObject([{ outfitId: outfit, itemIds: [ids[4], ids[0]] }, { outfitId: null, name: 'Old one', rating: 'fine' }]);
  expect(before.wears[0].photo).toBeTruthy();
  expect(before.wishes).toHaveLength(1);
  expect(before.ideas).toMatchObject([{ name: 'Été', unowned: [{ type: 'Shirt', products: [{ price: '$5' }] }, { type: 'Hat' }] }]);
  expect(before.dislikes).toMatchObject([{ reason: 'Brown & “black” 🙈', itemIds: [ids[5], ids[0]], missing: 1 }]);
  expect(before.trips).toMatchObject([{ destination: 'Québec', packedIds: [ids[0]] }]);

  // Make sure the empty area cannot see the first one's photo files, or matching them would prove nothing.
  for (const item of before.items) {
    await copy.post('/restore/start', { item });
    await expect(copy.post('/restore/finish', { item })).rejects.toThrow();
  }

  // Restore into the empty area, with the connection failing partway through the first time.
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const there = await other.newPage();
  await open(there, EMPTY);
  let broken = true;
  let puts = 0;
  await there.route(/storage\./, (r) => (r.request().method() === 'PUT' && broken && ++puts > 8 ? r.abort() : r.continue()));
  const restore = async () => {
    there.once('dialog', (d) => { expect(d.message()).toContain('has 6 items and 9 photos'); void d.accept(); });
    await there.getByLabel('Backup file').setInputFiles(file);
  };
  await restore();
  await expect(there.getByText(/could not be restored/)).toBeVisible({ timeout: 40_000 });
  const partly = (await copy.saved()).items.length;
  expect(partly).toBeLessThan(6);
  broken = false;
  await restore();
  await expect(there.getByText(`Restored ${6 - partly} item`)).toBeVisible({ timeout: 40_000 });
  expect(await copy.saved()).toEqual(before);
  expect(await copy.files()).toEqual(beforeFiles);

  // Restoring again changes nothing, even after an edit. A deleted item comes back.
  await copy.post('/items/details', { itemIds: [ids[4]], set: { name: 'Edited later' } });
  await copy.post('/delete', { itemIds: [ids[0]] });
  await restore();
  await expect(there.getByText('Restored 1 item.')).toBeVisible({ timeout: 40_000 });
  const after = await copy.saved();
  expect([after.looks, after.style]).toEqual([before.looks, before.style]);
  expect(after.items.find((i) => i.id === ids[4])!.name).toBe('Edited later');
  expect(after.items.find((i) => i.id === ids[0])).toEqual(before.items.find((i) => i.id === ids[0]));
  await Promise.all([dev.empty(), copy.empty()]);
  await context.close();
  await other.close();
});
