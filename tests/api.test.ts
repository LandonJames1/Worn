import { beforeAll, expect, test } from 'vitest';

const API = process.env.VITE_API_URL!;
const AUTH = process.env.WORN_AUTH_URL!;
const SITE = 'https://landonjames1.github.io';
const email = process.env.WORN_EMAIL!;
const password = process.env.WORN_PASSWORD!;
let token = '';

const call = (path: string, body?: unknown, t = token, origin = SITE) =>
  fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { origin, 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const put = (url: string, type = 'image/jpeg') => fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: jpeg });

async function upload(to: object = {}, expected = 200) {
  const id = crypto.randomUUID();
  const links = await (await call('/uploads', { id, width: 10, height: 10 })).json() as { fullUrl: string; thumbUrl: string };
  expect((await put(links.fullUrl)).status).toBe(200);
  expect((await put(links.thumbUrl)).status).toBe(200);
  expect((await call(`/uploads/${id}/complete`, to)).status).toBe(expected);
  return id;
}
type Items = { items: { id: string; name: string | null; archived: boolean; type: string | null; color: string | null; brand: string | null; mainPhotoId: string; photos: { id: string; kind: string; thumbUrl: string; thumbMaskUrl: string | null; earlier: { id: string }[] }[] }[] };
const items = async () => (await (await call('/items')).json() as Items).items;
const itemOf = async (photo: string) => (await items()).find((i) => i.photos.some((p) => p.id === photo))!;

beforeAll(async () => {
  const res = await call('/sign-in', { email, password }, '');
  expect(res.status).toBe(200);
  token = (await res.json() as { token: string }).token;
}, 60_000);

test('nobody can create an account', async () => {
  const res = await fetch(`${AUTH}/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE },
    body: JSON.stringify({ email: `x${Date.now()}@example.com`, password: 'a-long-password-1', name: 'X' }),
  });
  expect(res.status).toBe(400);
  expect((await res.json() as { code: string }).code).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');
});

test('wrong password and unknown email get the same answer', async () => {
  const a = await call('/sign-in', { email, password: 'wrong-password-1' }, '');
  const b = await call('/sign-in', { email: 'nobody@example.com', password: 'wrong-password-1' }, '');
  expect([a.status, b.status]).toEqual([401, 401]);
  expect(await a.json()).toEqual(await b.json());
});

test('every private address refuses callers without a valid session', async () => {
  const id = crypto.randomUUID();
  const calls: [string, unknown?][] = [
    ['/items'], [`/photos/${id}/url`], ['/uploads', { id }], [`/uploads/${id}/complete`, {}],
    ['/items/group', { itemIds: [id, id] }], [`/photos/${id}/split`, {}], ['/sign-out', {}], ['/delete', { photoIds: [id] }], ['/items/details', { itemIds: [id], set: { type: 'Shirt' } }],
    [`/photos/${id}/main`, {}], [`/photos/${id}/use`, {}], [`/photos/${id}/kind`, { kind: 'label' }],
    ['/items/archive', { itemIds: [id], archived: true }], ['/export'], ['/restore/plans', {}], ['/ideas/save', {}], ['/ideas/fill', {}], ['/ideas/delete', { id }], ['/dislikes/save', {}], ['/dislikes/delete', { id }], ['/outfits/save', {}], ['/outfits/delete', { id }], ['/trips/save', {}], ['/trips/delete', { id }], ['/trips/pack', { id }], ['/restore/start', { item: {} }], ['/restore/finish', { item: {} }], [`/groupings/${id}/undo`, {}], ['/suggestions', { photoId: id, image: '/9j/' }], ['/suggestions/dismiss', { itemId: id }], ['/chat', { messages: [] }], ['/products', { search: 'x' }], ['/places', { name: 'Paris' }], ['/style', { height: 'x' }], ['/style/remember', { text: 'x' }], ['/restore/style', {}], ['/looks/note', { id, note: 'x' }], ['/looks/group', { ids: [id], name: 'x' }], ['/looks/group/rename', { from: 'x', to: 'y' }], ['/wears/save', { id }], ['/wears/delete', { id }], ['/wishes/save', { id }], ['/wishes/delete', { id }], ['/unknown'],
  ];
  await Promise.all(calls.map(async ([path, body]) => {
    expect((await call(path, body, '')).status, path).toBe(401);
    expect((await call(path, body, 'A'.repeat(43))).status, path).toBe(401);
  }));
});

test('other websites are refused', async () => {
  const res = await call('/items', undefined, token, 'https://evil.example');
  expect(res.status).toBe(403);
  expect(res.headers.get('access-control-allow-origin')).toBeNull();
});

test('photos only open through a signed link', async () => {
  const id = await upload();
  const { url } = await (await call(`/photos/${id}/url`)).json() as { url: string };
  expect((await fetch(url)).status).toBe(200);
  const bare = url.split('?')[0];
  expect([401, 403]).toContain((await fetch(bare)).status);
  const tampered = new URL(url);
  tampered.searchParams.set('X-Amz-Expires', '86400');
  expect([401, 403]).toContain((await fetch(tampered)).status);
  expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('900');
});

test('photo storage only answers the app in browsers', async () => {
  const id = await upload();
  const { url } = await (await call(`/photos/${id}/url`)).json() as { url: string };
  const preflight = (origin: string) => fetch(url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' } });
  expect((await preflight(SITE)).headers.get('access-control-allow-origin')).toBe(SITE);
  expect((await preflight('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
});

test('retrying a finished upload does not make a second item', async () => {
  const id = await upload();
  const before = (await items()).length;
  expect((await (await call('/uploads', { id })).json() as { done: boolean }).done).toBe(true);
  await call(`/uploads/${id}/complete`, {});
  expect((await items()).length).toBe(before);
});

test('an unfinished upload cannot be completed', async () => {
  const id = crypto.randomUUID();
  await call('/uploads', { id });
  expect((await call(`/uploads/${id}/complete`, {})).status).toBe(409);
});

test('group, then split, keeps every photo', async () => {
  const [a, b, c] = [await upload(), await upload(), await upload()];
  const ids = [(await itemOf(a)).id, (await itemOf(b)).id, (await itemOf(c)).id];
  expect((await call('/items/group', { itemIds: ids })).status).toBe(200);
  const grouped = await itemOf(a);
  expect(grouped.photos.map((p) => p.id).sort()).toEqual([a, b, c].sort());
  expect(grouped.mainPhotoId).toBe(a);
  expect((await call('/items/group', { itemIds: ids })).status).toBe(409);
  expect((await call(`/photos/${a}/split`, {})).status).toBe(200);
  expect((await itemOf(a)).photos).toHaveLength(1);
  const rest = await itemOf(b);
  expect(rest.photos.map((p) => p.id).sort()).toEqual([b, c].sort());
  expect([b, c]).toContain(rest.mainPhotoId);
}, 30_000);

test('deleting removes the photo files, and the item once it is empty', async () => {
  const [a, b, c] = [await upload(), await upload(), await upload()];
  const link = async (id: string) => (await (await call(`/photos/${id}/url`)).json() as { url: string }).url;
  const [urlA, urlC] = [await link(a), await link(c)];
  const thumbA = (await itemOf(a)).photos[0].thumbUrl;
  await call('/items/group', { itemIds: [(await itemOf(a)).id, (await itemOf(b)).id] });

  expect((await call('/delete', { photoIds: [a] })).status).toBe(200);
  expect([(await fetch(urlA)).status, (await fetch(thumbA)).status]).toEqual([404, 404]);
  const left = await itemOf(b);
  expect(left.photos.map((p) => p.id)).toEqual([b]);
  expect(left.mainPhotoId).toBe(b);
  expect((await fetch(urlC)).status).toBe(200);

  expect((await call('/delete', { itemIds: [left.id, (await itemOf(c)).id] })).status).toBe(200);
  const now = await items();
  expect(now.some((i) => i.photos.some((p) => [a, b, c].some((id) => id === p.id)))).toBe(false);
  expect((await call('/delete', {})).status).toBe(400);
}, 30_000);

test('a cutout stores its shape, needs every file, and deletes them all', async () => {
  const id = crypto.randomUUID();
  const links = await (await call('/uploads', { id, width: 10, height: 10, cutout: true })).json() as Record<string, string>;
  await put(links.fullUrl);
  await put(links.thumbUrl);
  await put(links.thumbMaskUrl, 'image/png');
  expect((await call(`/uploads/${id}/complete`, {})).status).toBe(409);
  expect((await put(links.maskUrl, 'image/png')).status).toBe(200);
  expect((await call(`/uploads/${id}/complete`, {})).status).toBe(200);
  const urls = Object.values(await (await call(`/photos/${id}/url`)).json() as Record<string, string>);
  expect(urls).toHaveLength(4);
  expect(await Promise.all(urls.map(async (u) => (await fetch(u)).status))).toEqual([200, 200, 200, 200]);
  expect([401, 403]).toContain((await fetch(urls[1].split('?')[0])).status);
  await call('/delete', { photoIds: [id] });
  expect(await Promise.all(urls.map(async (u) => (await fetch(u)).status))).toEqual([404, 404, 404, 404]);
}, 30_000);

test('details change only what is sent, and only to allowed values', async () => {
  const [a, b] = [await itemOf(await upload()), await itemOf(await upload())];
  const set = (itemIds: string[], values: unknown) => call('/items/details', { itemIds, set: values });
  expect((await set([a.id], { brand: '  Gap ', color: 'White' })).status).toBe(200);
  expect((await set([a.id, b.id], { type: 'T-shirt' })).status).toBe(200);
  const [x, y] = [await itemOf(a.photos[0].id), await itemOf(b.photos[0].id)];
  expect([x.type, x.color, x.brand]).toEqual(['T-shirt', 'White', 'Gap']);
  expect([y.type, y.color, y.brand]).toEqual(['T-shirt', null, null]);
  await set([a.id], { brand: '' });
  expect((await itemOf(a.photos[0].id)).brand).toBeNull();
  await set([a.id], { name: " Dad's old tee " });
  expect((await itemOf(a.photos[0].id)).name).toBe("Dad's old tee");
  expect((await set([a.id, b.id], { name: 'Both' })).status).toBe(400);
  for (const bad of [{ type: 'Spaceship' }, { color: 5 }, { brand: 'x'.repeat(81) }, { id: a.id }, {}]) expect((await set([a.id], bad)).status).toBe(400);
}, 30_000);

test('grouping fills blanks without replacing details, and undo restores everything', async () => {
  const [pa, pb] = [await upload(), await upload()];
  const [a, b] = [await itemOf(pa), await itemOf(pb)];
  await call('/items/details', { itemIds: [a.id], set: { color: 'White' } });
  await call('/items/details', { itemIds: [b.id], set: { color: 'Black', type: 'Shirt' } });
  const { undoId } = await (await call('/items/group', { itemIds: [a.id, b.id] })).json() as { undoId: string };
  let one = await itemOf(pb);
  expect([one.id, one.color, one.type]).toEqual([a.id, 'White', 'Shirt']);
  await call(`/photos/${pb}/main`, {});
  expect((await itemOf(pb)).mainPhotoId).toBe(pb);
  expect((await call(`/groupings/${undoId}/undo`, {})).status).toBe(200);
  one = await itemOf(pa);
  const two = await itemOf(pb);
  expect([one.id, one.color, one.type, one.mainPhotoId, one.photos.length]).toEqual([a.id, 'White', null, pa, 1]);
  expect([two.id, two.color, two.type, two.mainPhotoId, two.photos.length]).toEqual([b.id, 'Black', 'Shirt', pb, 1]);
  expect((await call(`/groupings/${undoId}/undo`, {})).status).toBe(409);
}, 30_000);

test('undo is refused once a photo has been split out', async () => {
  const [pa, pb] = [await upload(), await upload()];
  const ids = [(await itemOf(pa)).id, (await itemOf(pb)).id];
  const { undoId } = await (await call('/items/group', { itemIds: ids })).json() as { undoId: string };
  await call(`/photos/${pb}/split`, {});
  expect((await call(`/groupings/${undoId}/undo`, {})).status).toBe(409);
  expect((await itemOf(pa)).photos).toHaveLength(1);
  expect((await itemOf(pb)).photos).toHaveLength(1);
}, 30_000);

const shape = async (photo: string) => {
  const i = await itemOf(photo);
  return { main: i.mainPhotoId, photos: i.photos.map((p) => [p.id, p.kind, ...p.earlier.map((e) => e.id)]) };
};

test('replacing a photo keeps the earlier one, in the same place, and can go back', async () => {
  const a = await upload();
  const itemId = (await itemOf(a)).id;
  const back = await upload({ itemId });
  const b = await upload({ replaces: a });
  expect(await shape(b)).toEqual({ main: b, photos: [[b, 'garment', a], [back, 'garment']] });
  await upload({ replaces: a }, 409);
  const d = await upload({ replaces: b });
  expect((await call(`/photos/${b}/use`, {})).status).toBe(200);
  expect(await shape(b)).toEqual({ main: b, photos: [[b, 'garment', d, a], [back, 'garment']] });
  expect((await call(`/photos/${a}/main`, {})).status).toBe(404);
  // Splitting takes the earlier photos along. Deleting removes them too.
  await call(`/photos/${b}/split`, {});
  expect(await shape(b)).toEqual({ main: b, photos: [[b, 'garment', d, a]] });
  expect(await shape(back)).toEqual({ main: back, photos: [[back, 'garment']] });
  const old = (await (await call(`/photos/${a}/url`)).json() as { url: string }).url;
  await call('/delete', { photoIds: [b] });
  expect(await itemOf(b)).toBeUndefined();
  expect((await fetch(old)).status).toBe(404);
}, 40_000);

test('a label never becomes the main photo while there is another', async () => {
  const a = await upload();
  const itemId = (await itemOf(a)).id;
  const label = await upload({ itemId, kind: 'label' });
  const back = await upload({ itemId });
  expect(await shape(a)).toEqual({ main: a, photos: [[a, 'garment'], [back, 'garment'], [label, 'label']] });
  expect((await call(`/photos/${label}/main`, {})).status).toBe(404);
  expect((await call(`/photos/${a}/kind`, { kind: 'label' })).status).toBe(200);
  expect((await itemOf(a)).mainPhotoId).toBe(back);
  expect((await call(`/photos/${back}/kind`, { kind: 'label' })).status).toBe(409);
  await call('/delete', { photoIds: [back] });
  expect((await itemOf(a)).mainPhotoId).toBe(a);
}, 40_000);

test('one photo can show a piece open, and it is never the main photo', async () => {
  const a = await upload();
  const itemId = (await itemOf(a)).id;
  const kind = async (id: string, k: string) => (await call(`/photos/${id}/kind`, { kind: k })).status;
  expect(await kind(a, 'open')).toBe(409);
  expect(await kind(a, 'other')).toBe(400);
  const [b, c] = [await upload({ itemId }), await upload({ itemId })];
  expect(await kind(a, 'open')).toBe(200);
  expect(await shape(a)).toEqual({ main: b, photos: [[a, 'open'], [b, 'garment'], [c, 'garment']] });
  expect((await call(`/photos/${a}/main`, {})).status).toBe(404);
  // Marking another one takes over from the first.
  expect(await kind(c, 'open')).toBe(200);
  expect(await shape(a)).toEqual({ main: b, photos: [[a, 'garment'], [b, 'garment'], [c, 'open']] });
  // A replacement is still the open photo.
  const d = await upload({ replaces: c });
  expect((await shape(a)).photos[2]).toEqual([d, 'open', c]);
  await call('/delete', { photoIds: [a, b] });
  expect((await itemOf(d)).mainPhotoId).toBe(d);
}, 40_000);

test('archived items are kept unchanged until restored', async () => {
  const a = await upload();
  const { id } = await itemOf(a);
  await call('/items/details', { itemIds: [id], set: { type: 'Shirt' } });
  await call('/items/archive', { itemIds: [id], archived: true });
  expect((await itemOf(a)).archived).toBe(true);
  await call('/items/details', { itemIds: [id], set: { type: 'Coat' } });
  await upload({ itemId: id }, 409);
  await call('/items/archive', { itemIds: [id], archived: false });
  const back = await itemOf(a);
  expect([back.archived, back.type, back.photos.length]).toEqual([false, 'Shirt', 1]);
}, 30_000);

test('undo is refused if it would separate a photo from the one it replaced', async () => {
  const [a, b] = [await upload(), await upload()];
  const itemIds = [(await itemOf(a)).id, (await itemOf(b)).id];
  const { undoId } = await (await call('/items/group', { itemIds })).json() as { undoId: string };
  const n = await upload({ replaces: b });
  expect((await call(`/groupings/${undoId}/undo`, {})).status).toBe(409);
  expect((await itemOf(n)).photos).toHaveLength(2);
}, 30_000);

test('restoring refuses damaged items and never touches what is here', async () => {
  const a = await upload();
  const here = await itemOf(a);
  type Saved = { id: string; name: string | null; mainPhotoId: string; createdAt: string; photos: { id: string; replaces: string | null }[] };
  const saved = (await (await call('/export')).json() as { items: Saved[] }).items.find((i) => i.id === here.id)!;
  const finish = async (item: unknown) => { const r = await call('/restore/finish', { item }); return [r.status, (await r.json() as { photos?: number }).photos]; };
  expect(await finish({ ...saved, name: 'Changed' })).toEqual([200, 0]);
  expect((await itemOf(a)).name).toBeNull();
  // The same photo under another item id is still the photo that is already here.
  expect(await finish({ ...saved, id: crypto.randomUUID() })).toEqual([200, 0]);
  const fresh = crypto.randomUUID();
  const other = { ...saved, id: crypto.randomUUID(), mainPhotoId: fresh, photos: [{ ...saved.photos[0], id: fresh }] };
  expect((await finish(other))[0]).toBe(404);
  const photo = other.photos[0];
  const twin = crypto.randomUUID();
  for (const bad of [null, {}, { ...other, photos: [] }, { ...other, name: 'x'.repeat(81) }, { ...other, createdAt: 'soon' },
    { ...other, mainPhotoId: a }, { ...other, photos: [{ ...photo, replaces: fresh }] },
    { ...other, photos: [{ ...photo, replaces: twin }, { ...photo, id: twin, replaces: fresh }] }]) {
    expect((await call('/restore/start', { item: bad })).status).toBe(400);
  }
}, 30_000);

test('outfits and trips follow items as they are grouped, undone, and deleted', async () => {
  const photos = [await upload(), await upload(), await upload()];
  const all = await items();
  const [a, b, c] = photos.map((p) => all.find((i) => i.photos.some((x) => x.id === p))!.id);
  type Plan = { outfits: { id: string; name: string | null; itemIds: string[] }[]; trips: { id: string; destination: string; startDate: string | null; outfitIds: string[]; itemIds: string[]; packedIds: string[] }[] };
  const [outfit, trip] = [crypto.randomUUID(), crypto.randomUUID()];
  const now = async () => {
    const p = await (await call('/items')).json() as Plan;
    return { outfit: p.outfits.find((x) => x.id === outfit), trip: p.trips.find((x) => x.id === trip) };
  };
  const ok = async (path: string, body: unknown, status = 200) => expect((await call(path, body)).status, path).toBe(status);
  await ok('/outfits/save', { id: outfit, name: ' Dinner ', itemIds: [c, a, b, crypto.randomUUID()] });
  await ok('/outfits/save', { id: outfit, name: '', itemIds: [] }, 400);
  await ok('/trips/save', { id: trip, destination: 'Rome', startDate: '2027-02-01', endDate: '2027-02-05', outfitIds: [outfit], itemIds: [b] });
  for (const bad of [{ destination: ' ' }, { startDate: '2027-02-30' }, { endDate: '2027-01-01' }, { itemIds: 'x' }]) {
    await ok('/trips/save', { id: trip, destination: 'Rome', startDate: '2027-02-01', endDate: null, outfitIds: [], itemIds: [], ...bad }, 400);
  }
  await ok('/trips/pack', { id: trip, itemId: b, packed: true });
  expect(await now()).toMatchObject({ outfit: { name: 'Dinner', itemIds: [c, a, b] }, trip: { startDate: '2027-02-01', itemIds: [b], packedIds: [b] } });

  const { undoId } = await (await call('/items/group', { itemIds: [a, b] })).json() as { undoId: string };
  expect(await now()).toMatchObject({ outfit: { itemIds: [c, a] }, trip: { itemIds: [a], packedIds: [a] } });
  await ok(`/groupings/${undoId}/undo`, {});
  expect(await now()).toMatchObject({ outfit: { itemIds: [c, a, b] }, trip: { itemIds: [b], packedIds: [b] } });

  await call('/items/group', { itemIds: [a, b] });
  await ok('/trips/pack', { id: trip, itemId: a, packed: false });
  expect((await now()).trip!.packedIds).toEqual([]);
  await call('/delete', { itemIds: [a] });
  expect(await now()).toMatchObject({ outfit: { itemIds: [c] }, trip: { itemIds: [] } });
  await ok('/outfits/delete', { id: outfit });
  expect((await now()).trip!.outfitIds).toEqual([]);
  await ok('/trips/delete', { id: trip });
  expect(await itemOf(photos[2])).toBeDefined();
}, 40_000);

test('Claude suggests without changing the item, is asked once, and stops clearly on problems', async () => {
  const ai = async () => (await (await call('/items')).json() as { ai: { ready: boolean; spent: number; limit: number } }).ai;
  const picture = (say = '') => Buffer.concat([jpeg, Buffer.from(`fake:${say}`)]).toString('base64');
  const ask = (photoId: string, image = picture()) => call('/suggestions', { photoId, image });
  type Suggested = { type: string | null; color: string | null; pattern: string | null; suggestion: unknown };
  const now = async (photo: string) => (await itemOf(photo)) as unknown as Suggested;
  const none = { name: null, brand: null, size: null, material: null };
  const blank = { type: null, fit: null, sleeves: null, color: null, pattern: null, ...none };
  const seen = { type: 'Shirt', fit: 'Boxy', sleeves: 'Short sleeve', color: 'Navy, White', pattern: 'Striped', name: 'Navy Rain Shirt', material: 'Nylon, water resistant' };
  const shirt = { ...none, ...seen };
  const before = await ai();
  expect(before).toMatchObject({ ready: true, limit: 5 });

  const a = await upload();
  expect((await now(a)).suggestion).toBeNull();
  const twice = await Promise.all([ask(a), ask(a)]);
  expect(twice.map((r) => r.status)).toEqual([200, 200]);
  expect(await now(a)).toMatchObject({ ...blank, suggestion: shirt });
  expect(await (await ask(a)).json()).toEqual({ suggestion: shirt });
  // 600 tokens in and 30 out, paid for once.
  expect((await ai()).spent - before.spent).toBeCloseTo(0.000075, 9);

  // Accepting fills blanks only.
  const item = (await itemOf(a)).id;
  await call('/items/details', { itemIds: [item], set: { color: 'Black' } });
  await call('/items/details', { itemIds: [item], set: seen, onlyBlank: true });
  expect(await now(a)).toMatchObject({ ...shirt, color: 'Black' });

  // A label is read once it is marked as one, even on an item that already has a type. It never replaces what was entered.
  const label = await upload({ itemId: item });
  const toAsk = async () => (await itemOf(a) as unknown as { toAsk: string[] }).toAsk;
  expect(await toAsk()).toEqual([]);
  await call(`/photos/${label}/kind`, { kind: 'label' });
  expect(await toAsk()).toEqual([label]);
  const guessed = 'Nylon, water resistant';
  const printed = { brand: 'Gap', size: 'M', material: '80% cotton, 20% polyester' };
  expect(await (await ask(label)).json()).toEqual({ suggestion: { ...seen, ...printed } });
  expect(await toAsk()).toEqual([]);
  await call('/items/details', { itemIds: [item], set: { size: 'L' } });
  await call('/items/details', { itemIds: [item], set: printed, onlyBlank: true });
  expect(await now(a)).toMatchObject({ brand: 'Gap', size: 'L', material: guessed });
  // A label may correct Claude's own guess, but only while it is still that guess.
  await call('/items/details', { itemIds: [item], set: printed, onlyBlank: true, over: { material: 'Something else' } });
  expect(await now(a)).toMatchObject({ material: guessed });
  await call('/items/details', { itemIds: [item], set: printed, onlyBlank: true, over: { material: guessed, size: null } });
  expect(await now(a)).toMatchObject({ ...seen, color: 'Black', ...printed, size: 'L' });
  expect((await ask(crypto.randomUUID())).status).toBe(404);
  // Fit and sleeves go away when the type no longer has them.
  await call('/items/details', { itemIds: [item], set: { type: 'Jacket' } });
  expect(await now(a)).toMatchObject({ type: 'Jacket', fit: 'Boxy', sleeves: null });
  await call('/items/details', { itemIds: [item], set: { type: 'Bag' } });
  expect(await now(a)).toMatchObject({ type: 'Bag', fit: null, material: printed.material });

  const b = await upload();
  for (const [say, words] of [['credit', 'out of credit'], ['key', 'did not accept the key']]) {
    const res = await ask(b, picture(say));
    expect(res.status).toBe(503);
    expect((await res.json() as { error: string }).error).toContain(words);
    expect((await now(b)).suggestion).toBeNull();
  }
  // Unclear, unknown, refused, and unreadable answers all stay blank, and are not paid for again.
  for (const say of ['unsure', 'broken', 'refusal', 'image']) {
    const photo = await upload();
    expect(await (await ask(photo, picture(say))).json(), say).toEqual({ suggestion: blank });
    expect(await now(photo)).toMatchObject({ ...blank, suggestion: blank });
  }
  const odd = await upload();
  expect(await (await ask(odd, picture('odd'))).json()).toEqual({ suggestion: { ...blank, type: 'Jeans' } });
  // Dismissed suggestions are gone, and are not paid for again.
  expect((await call('/suggestions/dismiss', { itemId: item })).status).toBe(200);
  expect(await now(a)).toMatchObject({ suggestion: blank, toAsk: [], type: 'Bag' });
  // Several items can take the same suggested name, but naming several at once by hand is still refused.
  const pair = await Promise.all([upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  expect((await call('/items/details', { itemIds: pair, set: { name: 'Rain Jacket' } })).status).toBe(400);
  expect((await call('/items/details', { itemIds: pair, set: { name: 'Rain Jacket' }, onlyBlank: true })).status).toBe(200);
  expect((await call('/items/details', { itemIds: pair, set: { color: 'Camo, Maroon' } })).status).toBe(200);
  expect((await call('/items/details', { itemIds: pair, set: { name: null } })).status).toBe(200);
  for (const image of ['', 'aGVsbG8=', `/9j/${'A'.repeat(1_600_000)}`]) expect((await ask(b, image)).status).toBe(400);
  // Deleting a photo with a suggestion still works.
  expect((await call('/delete', { photoIds: [a] })).status).toBe(200);
}, 60_000);

test('chat sees the closet, only answers with real clothes, and changes nothing', async () => {
  type Answer = { text?: string; cards?: { kind: string; name: string; note: string; itemIds: string[] }[]; spent: number; error?: string };
  const sheet = Buffer.from(jpeg).toString('base64');
  const [a, b, c] = await Promise.all([upload(), upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  await call('/items/details', { itemIds: [a], set: { name: 'Old Tee', type: 'T-shirt', color: 'Navy, White' } });
  await call('/items/archive', { itemIds: [c], archived: true });
  const outfit = crypto.randomUUID();
  await call('/outfits/save', { id: outfit, name: 'Friday', itemIds: [b, a] });
  const send = async (over: object = {}) => call('/chat', { itemIds: [a, b, c], sheets: [sheet], today: '2026-12-28', messages: [{ role: 'user', text: 'hello' }], ...over });
  const said = async (text: string) => (await (await send({ messages: [{ role: 'user', text }] })).json()) as Answer;
  const before = (await (await call('/items')).json() as { ai: { spent: number } }).ai.spent;
  const stored = JSON.stringify(await (await call('/export')).json().then((x) => { const { savedAt: _, ...rest } = x as { savedAt: string }; return rest; }));

  const first = await said('hello');
  expect(first.text).toBe('You said: hello');
  // Numbers that are not in the closet are dropped, and so is a card with nothing left in it.
  expect(first.cards).toEqual([
    { kind: 'outfit', name: 'Easy Weekend', note: 'The colors sit well together.', itemIds: [b, a], unowned: [] },
    { kind: 'items', name: 'Nearly The Same', note: 'These do the same job.', itemIds: [a], unowned: [] },
  ]);
  // 100 new, 1,000 saved for reuse, and 10,000 reused tokens in, 200 out.
  expect(first.spent - before).toBeCloseTo(0.0002 + 0.0025 + 0.001 + 0.002, 6);

  const messages = [{ role: 'user', text: 'hello' }, { role: 'assistant', text: first.text, cards: first.cards }, { role: 'user', text: 'fake:echo' }];
  const echo = JSON.parse(((await (await send({ messages })).json()) as Answer).text!);
  expect(echo).toMatchObject({ turns: 'uau', sheets: 1, cached: 2 });
  expect(echo.pieces).toEqual(['1. name: Old Tee; type: T-shirt; color: Navy and white', '2. No details yet', '3. No longer in the closet']);
  expect(echo.now).toContain('2026-12-28');
  expect(echo.now).toContain('- Friday: 2, 1');
  expect(JSON.parse(echo.before)).toMatchObject({ reply: 'You said: hello', cards: [{ items: [2, 1] }, { items: [1] }] });
  // The weather comes along once a city is picked. A broken forecast never stops the chat.
  const place = { name: 'Springfield, Illinois', latitude: 39.8, longitude: 10 };
  const told = async (over: object) => JSON.parse(((await (await send({ messages, ...over })).json()) as Answer).text!).now as string;
  expect(echo.now).toContain('Monday, 2026-12-28');
  expect(echo.now).toContain('have not picked their city');
  expect(await told({ place })).toContain(`Weather in Springfield, Illinois:
Right now: overcast, 34, feels like 28, wind 5 mph
Monday 2026-12-28: clear, high 48, low 23, feels like 18 to 43, 0% chance of rain or snow, wind up to 7 mph
Tuesday 2026-12-29: snow showers, high 30, low 20, feels like 12 to 25, 80% chance of rain or snow, 2.3 in of snow, wind up to 20 mph
My style:
Nothing written yet
My saved outfits:`);
  expect(await told({ place: { ...place, latitude: 1 } })).toContain('could not be loaded');
  for (const p of [{ ...place, latitude: 91 }, { ...place, longitude: '10' }, { ...place, name: '' }, 'Paris']) expect((await send({ place: p })).status).toBe(400);
  // A long chat drops its start, and still begins with a question that has the closet in it.
  const long = [...Array.from({ length: 20 }, () => messages.slice(0, 2)).flat(), messages[2]];
  expect(JSON.parse(((await (await send({ messages: long })).json()) as Answer).text!)).toMatchObject({ turns: `${'ua'.repeat(10)}u`, sheets: 1 });

  for (const [say, words] of [['credit', 'out of credit'], ['key', 'did not accept the key'], ['refusal', 'would not answer'], ['broken', 'did not finish'], ['schema', 'did not finish']]) {
    const answer = await said(`fake:${say}`);
    expect(answer.error, say).toContain(words);
    expect(answer.cards).toBeUndefined();
  }
  const bad = [{ messages: [] }, { messages: messages.slice(0, 2) }, { messages: [{ role: 'user', text: ' ' }] }, { messages: [{ role: 'user', text: 'x'.repeat(2001) }] },
    { messages: [{ role: 'system', text: 'hi' }] }, { sheets: [] }, { sheets: [sheet, sheet] }, { sheets: ['aGVsbG8='] }, { itemIds: ['x'] }, { today: 'soon' }, { today: null }];
  for (const over of bad) expect((await send(over)).status, JSON.stringify(over).slice(0, 80)).toBe(400);
  const { savedAt: _, ...after } = await (await call('/export')).json() as { savedAt: string };
  expect(JSON.stringify(after)).toBe(stored);
  await call('/outfits/delete', { id: outfit });
  expect((await call('/delete', { itemIds: [a, b, c] })).status).toBe(200);
}, 60_000);

test('chat plans a trip around the weather there, and only suggests it', async () => {
  type Answer = { text: string; cards: { kind: string; itemIds: string[] }[]; trip: object | null; spent: number; error?: string };
  const [a, b, c] = await Promise.all([upload(), upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  const base = { itemIds: [a, b, c], sheets: [Buffer.from(jpeg).toString('base64')], today: '2026-12-28' };
  const send = async (messages: object[]) => (await (await call('/chat', { ...base, messages })).json()) as Answer;
  const ask = (text: string) => send([{ role: 'user', text }]);
  const spent = async () => (await (await call('/items')).json() as { ai: { spent: number } }).ai.spent;
  const plans = async () => { const { trips, outfits } = await (await call('/items')).json() as { trips: object[]; outfits: object[] }; return { trips, outfits }; };
  const before = await plans();
  const start = await spent();

  // Too far off to forecast, so it goes by past years. Pieces already in an outfit are not listed again as extras.
  const plan = await ask('fake:trip Paris France 2027-05-03 2027-05-09');
  expect(plan.text).toContain('Paris, Île-de-France, France, in Fahrenheit:');
  expect(plan.text).toContain('2027-05-03 to 2027-05-09, too far off to forecast. Typical, from the last 3 years: highs around 71 (70 to 75), lows around 50 (50 to 50), rain or snow on 14% of days');
  expect(plan.trip).toEqual({ tripId: null, destination: 'Paris', startDate: '2027-05-03', endDate: '2027-05-09', itemIds: [c] });
  expect(plan.cards).toMatchObject([{ kind: 'outfit', itemIds: [b, a] }]);
  // Both turns are paid for.
  expect(plan.spent - start).toBeCloseTo(0.0057 * 2, 6);
  // Partly within the forecast. The right Springfield is chosen by its state.
  const mixed = await ask('fake:trip Springfield Missouri 2026-12-29 2027-01-02');
  expect(mixed.text).toMatch(/^Springfield, Missouri, in Fahrenheit:\nTuesday 2026-12-29: snow showers.*\n2026-12-30 to 2027-01-02, too far off/);
  expect((await ask('fake:trip Atlantis Nowhere 2027-05-03 2027-05-09')).text).toContain('No place called Atlantis');
  expect((await ask('fake:trip Broken Nowhere 2027-05-03 2027-05-09')).text).toContain('could not be looked up');
  const wrong = await ask('fake:trip Paris France 2027-05-09 2027-05-03');
  expect(wrong.text).toContain('Give a city');
  expect(wrong.trip).toMatchObject({ startDate: null, endDate: null });
  // It never looks things up without end.
  const from = await spent();
  const loop = await ask('fake:loop Paris France 2027-05-03 2027-05-09');
  expect(loop.error).toContain('did not finish');
  expect(await spent() - from).toBeCloseTo(0.0057 * 5, 6);
  expect((await plans())).toEqual(before);

  // A plan for a saved trip points at it, and keeps its own name and dates. Later answers know the earlier plan.
  const id = crypto.randomUUID();
  await call('/trips/save', { id, destination: 'Rome', startDate: '2027-06-01', endDate: '2027-06-05', outfitIds: [], itemIds: [] });
  const more = await ask('fake:trip Paris France 2027-05-03 2027-05-09');
  expect(more.trip).toMatchObject({ tripId: id, destination: 'Rome', startDate: '2027-06-01', endDate: '2027-06-05' });
  const echo = JSON.parse((await send([{ role: 'user', text: 'plan' }, { role: 'assistant', text: more.text, cards: more.cards, trip: more.trip }, { role: 'user', text: 'fake:echo' }])).text);
  expect(JSON.parse(echo.before).trip).toEqual({ saved: Number(echo.now.match(/(\d+)\. Rome,/)[1]), destination: 'Rome', start: '2027-06-01', end: '2027-06-05', extras: [3] });
  await call('/trips/delete', { id });
  await call('/delete', { itemIds: [a, b, c] });
}, 60_000);

test('My style reaches the chat, holds its limits, and stays out of the closet', async () => {
  type Mine = { style: Record<string, string | null>; looks: { id: string; note: string | null; groups: string[]; thumbUrl: string }[]; items: unknown[] };
  const mine = async () => (await (await call('/items')).json()) as Mine;
  const blank = { height: null, weight: null, build: null, tops: null, bottoms: null, shoes: null, chest: null, waist: null, hips: null, inseam: null, preferences: null };
  const old = await mine();
  if (old.looks.length) await call('/delete', { photoIds: old.looks.map((l) => l.id) });
  expect((await call('/style', blank)).status).toBe(200);
  const count = (await mine()).items.length;

  // Only what is sent changes. Spaces are trimmed, and an empty value clears.
  await call('/style', { height: ' 5 ft 10 ', weight: '165 lb', preferences: 'Relaxed fits\nNo skinny jeans' });
  await call('/style', { weight: '' });
  expect((await mine()).style).toEqual({ ...blank, height: '5 ft 10', preferences: 'Relaxed fits\nNo skinny jeans' });
  for (const bad of [{ height: 'x'.repeat(81) }, { height: 5 }, { preferences: 'x'.repeat(4001) }]) expect((await call('/style', bad)).status).toBe(400);

  // Remembering adds one line, once, and never pushes anything out.
  for (let i = 0; i < 2; i++) await call('/style/remember', { text: 'I never  wear yellow' });
  expect((await mine()).style.preferences).toBe('Relaxed fits\nNo skinny jeans\nI never wear yellow');
  for (const text of ['', 'x'.repeat(301), null]) expect((await call('/style/remember', { text })).status).toBe(400);

  // Sixty photos at most, even when they arrive together.
  const first = await upload({ look: true });
  expect((await call('/looks/note', { id: first, note: 'The long coat' })).status).toBe(200);
  expect((await call('/looks/note', { id: crypto.randomUUID(), note: 'x' })).status).toBe(404);
  expect((await call('/looks/note', { id: first, note: 'x'.repeat(301) })).status).toBe(400);
  const more = await Promise.all(Array.from({ length: 61 }, async () => {
    const id = crypto.randomUUID();
    const links = await (await call('/uploads', { id, width: 10, height: 10 })).json() as { fullUrl: string; thumbUrl: string };
    await Promise.all([put(links.fullUrl), put(links.thumbUrl)]);
    return (await call(`/uploads/${id}/complete`, { look: true })).status;
  }));
  expect(more.filter((s) => s === 200)).toHaveLength(59);
  expect(more.filter((s) => s === 409)).toHaveLength(2);
  const full = await mine();
  expect(full.looks).toHaveLength(60);
  expect(full.looks[0]).toMatchObject({ id: first, note: 'The long coat' });
  expect(full.items).toHaveLength(count);
  expect((await fetch(full.looks[0].thumbUrl.split('?')[0])).ok).toBe(false);

  // Groups: a photo can be in several, capitals do not make a new one, and a group ends with its last photo.
  const [one, two, three] = full.looks.map((l) => l.id);
  const groups = async () => (await mine()).looks.slice(0, 3).map((l) => l.groups);
  expect(await groups()).toEqual([[], [], []]);
  const group = async (body: object) => (await call('/looks/group', body)).status;
  expect(await group({ ids: [one, two], name: ' Summer  outfits ' })).toBe(200);
  expect(await group({ ids: [two, three], name: 'summer Outfits' })).toBe(200);
  await call('/looks/note', { id: one, note: 'The long coat', groups: ['Fancy', 'SUMMER OUTFITS', 'fancy'] });
  expect(await groups()).toEqual([['Fancy', 'Summer outfits'], ['Summer outfits'], ['Summer outfits']]);
  await call('/looks/note', { id: one, note: 'The long coat' });
  expect((await groups())[0]).toEqual(['Fancy', 'Summer outfits']);
  await call('/looks/group/rename', { from: 'Summer outfits', to: 'summer' });
  await group({ ids: [two], name: 'Summer', remove: true });
  expect(await groups()).toEqual([['Fancy', 'summer'], [], ['summer']]);
  await call('/looks/group/rename', { from: 'summer', to: 'Summer' });
  await call('/looks/group/rename', { from: 'Fancy', to: 'summer' });
  expect(await groups()).toEqual([['Summer'], [], ['Summer']]);
  await call('/looks/note', { id: one, note: 'The long coat', groups: ['Summer', 'Fancy'] });
  for (const bad of [{ ids: [], name: 'x' }, { ids: ['x'], name: 'x' }, { ids: [one], name: ' ' }, { ids: [one], name: 'x'.repeat(41) }, { ids: [one] }]) expect(await group(bad)).toBe(400);
  expect((await call('/looks/note', { id: one, note: '', groups: Array.from({ length: 11 }, (_, i) => `g${i}`) })).status).toBe(400);
  await call('/looks/note', { id: two, note: '', groups: Array.from({ length: 10 }, (_, i) => `g${i}`) });
  expect(await group({ ids: [two, three], name: 'Too many' })).toBe(409);
  expect((await groups())[2]).toEqual(['Summer']);

  // The chat is given all of it.
  const item = (await itemOf(await upload())).id;
  const sheet = Buffer.from(jpeg).toString('base64');
  const lookIds = [first, crypto.randomUUID()];
  const chat = async (text: string, over: object = {}) => call('/chat', { itemIds: [item], sheets: [sheet], today: '2026-12-28', messages: [{ role: 'user', text }], lookIds, lookSheets: [sheet], ...over });
  const answer = async (text: string, over: object = {}) => (await (await chat(text, over)).json()) as { text: string; remember: string | null; cards: object[]; trip: null };
  const echo = JSON.parse((await answer('fake:echo')).text);
  expect(echo.looks).toEqual(['Outfits I like. These are not my clothes.\nLook 1 [Summer; Fancy]: The long coat\nLook 2: removed, ignore it']);
  expect(echo).toMatchObject({ sheets: 2, cached: 4 });
  expect(echo.now).toContain('My style:\nHeight: 5 ft 10\nPreferences:\nRelaxed fits\nNo skinny jeans\nI never wear yellow\nMy saved outfits:');
  // An app that has not updated yet does not send photos. Something already written is not offered again.
  expect(JSON.parse((await answer('fake:echo', { lookIds: undefined, lookSheets: undefined })).text).looks).toEqual([]);
  expect((await answer('fake:remember')).remember).toBeNull();
  await call('/style', { preferences: 'x'.repeat(3990) });
  const offered = await answer('fake:remember');
  expect(offered.remember).toBe('I never wear yellow');
  expect((await mine()).style.preferences).toBe('x'.repeat(3990));
  expect((await call('/style/remember', { text: offered.remember })).status).toBe(409);
  const history = [{ role: 'user', text: 'hi' }, { role: 'assistant', ...offered }, { role: 'user', text: 'fake:echo' }];
  expect(JSON.parse(JSON.parse((await answer('', { messages: history })).text).before).remember).toBe('I never wear yellow');
  for (const over of [{ lookSheets: [] }, { lookSheets: [sheet, sheet] }, { lookSheets: ['aGVsbG8='] }, { lookIds: ['x'] }, { lookIds: Array(61).fill(first) }]) expect((await chat('hi', over)).status).toBe(400);

  // Restoring only fills blanks.
  await call('/style', { preferences: null });
  await call('/restore/style', { ...blank, height: '6 ft', shoes: '10' });
  expect((await mine()).style).toEqual({ ...blank, height: '5 ft 10', shoes: '10' });
  const { url } = await (await call(`/photos/${first}/url`)).json() as { url: string };
  await call('/delete', { photoIds: full.looks.map((l) => l.id), itemIds: [item] });
  expect((await fetch(url)).status).toBe(404);
  expect((await mine()).looks).toEqual([]);
  await call('/style', blank);
}, 90_000);

test('something to buy is suggested with search words, and photos are only looked up when asked', async () => {
  const id = (await itemOf(await upload())).id;
  const sheet = Buffer.from(jpeg).toString('base64');
  type Answer = { text: string; spent: number; buy: { name: string; note: string; search: string; itemIds: string[] }[] };
  const ask = async (...messages: object[]) => (await (await call('/chat', { itemIds: [id], sheets: [sheet], today: '2026-12-28', messages })).json()) as Answer;
  const { buy, spent } = await ask({ role: 'user', text: 'fake:buy' });
  // A piece that is not in the closet, and a suggestion with nothing to search for, are dropped.
  expect(buy).toEqual([{ name: 'Navy Blazer', note: 'It dresses up your jeans.', search: "men's navy blazer", itemIds: [id] }]);
  const again = await ask({ role: 'user', text: 'hi' }, { role: 'assistant', text: 'x', cards: [], buy }, { role: 'user', text: 'fake:echo' });
  expect(JSON.parse(JSON.parse(again.text).before).buy).toEqual([{ name: 'Navy Blazer', note: 'It dresses up your jeans.', search: "men's navy blazer", items: [1] }]);
  // An app that has not updated yet does not send this.
  expect(JSON.parse(JSON.parse((await ask({ role: 'user', text: 'hi' }, { role: 'assistant', text: 'x', cards: [] }, { role: 'user', text: 'fake:echo' })).text).before).buy).toEqual([]);

  type Found = { products: { name: string; store: string; price: string | null; url: string; photo: string }[]; spent: number };
  const look = async (search: unknown) => { const res = await call('/products', { search }); return { status: res.status, ...(await res.json() as Found & { error?: string }) }; };
  const found = await look(buy[0].search);
  expect(found.products).toEqual([
    { name: 'Navy Blazer', store: 'shop.example', price: '$120', url: 'https://shop.example/blazer', photo: 'https://shop.example/photos/1.jpg' },
    { name: 'Broken Photo Blazer', store: 'other.example', price: null, url: 'https://other.example/coat', photo: 'https://other.example/photos/broken.jpg' },
    { name: 'Knit Blazer', store: 'third.example', price: '$89.50', url: 'https://third.example/jacket', photo: 'https://third.example/photos/3.jpg' },
    { name: 'Wool Blazer', store: 'fourth.example', price: null, url: 'https://fourth.example/jacket', photo: 'https://fourth.example/photos/4.jpg' },
  ]);
  expect(found.spent).toBeGreaterThan(spent);
  // The next model takes over if the cheapest may not search. Its cost, and the search itself, are counted.
  const other = await look('fake:haiku');
  expect(other.products).toHaveLength(4);
  expect(other.spent - found.spent).toBeGreaterThan(0.0309);
  for (const nothing of ['fake:nothing', 'fake:busy']) expect(await look(nothing)).toMatchObject({ status: 200, products: [] });
  expect(await look('fake:off')).toMatchObject({ status: 503, error: 'Web search is turned off in your Claude account.' });
  expect((await look('fake:credit')).error).toContain('out of credit');
  for (const bad of ['', '  ', 'x'.repeat(101), 5, null]) expect((await look(bad)).status).toBe(400);
  await call('/delete', { photoIds: [], itemIds: [id] });
}, 60_000);

test('what was worn is remembered, reaches the chat, and outlives the outfit', async () => {
  const [a, b] = await Promise.all([upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  const [outfit, wear, other]: string[] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  type Seen = { items: { id: string; worn: { times: number; last: string } | null }[]; wears: { id: string; outfitId: string | null; name: string; wornOn: string; rating: string | null; itemIds: string[] }[] };
  const seen = async () => { const s = await (await call('/items')).json() as Seen; return { wears: s.wears.filter((w) => [wear, other].includes(w.id)), worn: [a, b].map((id) => s.items.find((i) => i.id === id)?.worn) }; };
  const save = async (over: object = {}) => (await call('/wears/save', { id: wear, outfitId: outfit, wornOn: '2026-12-20', rating: null, ...over })).status;
  expect(await save()).toBe(404);
  await call('/outfits/save', { id: outfit, name: 'Dinner', itemIds: [b, a] });
  const far = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  for (const bad of [{ wornOn: far }, { wornOn: null }, { wornOn: '2026-02-30' }, { rating: 'great' }, { rating: 'toString' }, { id: 'x' }, { outfitId: 'x' }]) expect(await save(bad), JSON.stringify(bad)).toBe(400);
  expect(await save()).toBe(200);
  expect(await save({ id: other })).toBe(409);
  expect(await save({ id: other, wornOn: '2026-12-22' })).toBe(200);
  expect(await save({ wornOn: '2026-12-22' })).toBe(409);
  // Rating it later changes only that. Changing the outfit does not change what was worn.
  await call('/outfits/save', { id: outfit, name: 'Dinner', itemIds: [a] });
  expect(await save({ wornOn: '2026-12-21', rating: 'loved' })).toBe(200);
  expect(await seen()).toMatchObject({
    wears: [{ id: other, wornOn: '2026-12-22', rating: null, itemIds: [b, a] }, { id: wear, outfitId: outfit, name: 'Dinner', wornOn: '2026-12-21', rating: 'loved', itemIds: [b, a] }],
    worn: [{ times: 2, last: '2026-12-22' }, { times: 2, last: '2026-12-22' }],
  });

  // The chat is told, and which piece or photo a question is about.
  const sheet = Buffer.from(jpeg).toString('base64');
  const ask = async (last: object, before: object[] = []) => call('/chat', { itemIds: [a, b], sheets: [sheet], today: '2026-12-28', messages: [...before, { role: 'user', text: 'fake:echo', ...last }] });
  const earlier = [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'x', cards: [] }];
  const echo = async (...args: Parameters<typeof ask>) => JSON.parse((await (await ask(...args)).json() as { text: string }).text) as { photos: number; about?: string; now: string };
  const told = await echo({ itemId: b, photo: sheet }, earlier);
  expect(told).toMatchObject({ photos: 1, about: 'In this photo I am wearing piece 2.' });
  expect(told.now).toContain('What I marked as worn, newest first:\n- Tuesday 2026-12-22: 2, 1\n- Monday 2026-12-21: 2, 1 (Loved it)\nTimes each piece was worn: 1 (2), 2 (2)');
  const plain = await echo({ itemId: crypto.randomUUID() }, earlier);
  expect([plain.photos, plain.about]).toEqual([0, undefined]);
  expect((await ask({ photo: 'aGVsbG8=' })).status).toBe(400);
  const withPhoto = [{ role: 'user', text: 'hi', photo: sheet }, earlier[1]];
  expect((await ask({ photo: sheet }, [...withPhoto, ...withPhoto])).status).toBe(200);
  expect((await ask({ photo: sheet }, [...withPhoto, ...withPhoto, ...withPhoto])).status).toBe(400);

  await call('/outfits/delete', { id: outfit });
  expect((await seen()).wears).toMatchObject([{ outfitId: null, itemIds: [b, a] }, { outfitId: null, name: 'Dinner' }]);
  // It can still be rated. Removing a day, or the last of its clothes, removes the record.
  expect(await save({ wornOn: '2026-12-21', rating: 'no' })).toBe(200);
  await call('/wears/delete', { id: other });
  expect(await seen()).toMatchObject({ wears: [{ id: wear, rating: 'no' }], worn: [{ times: 1 }, { times: 1 }] });
  await call('/delete', { itemIds: [a, b] });
  expect((await seen()).wears).toEqual([]);
}, 60_000);

test('an outfit that is not for them is remembered with why, and reaches the chat', async () => {
  const [a, b, c] = await Promise.all([upload(), upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  const [id, other]: string[] = [crypto.randomUUID(), crypto.randomUUID()];
  type Seen = { dislikes: { id: string; name: string; reason: string | null; itemIds: string[]; missing: number }[] };
  const seen = async () => (await (await call('/items')).json() as Seen).dislikes.filter((d) => [id, other].includes(d.id));
  const save = async (over: object = {}) => (await call('/dislikes/save', { id, name: 'Easy Weekend', reason: null, itemIds: [c, a, b], ...over })).status;
  for (const bad of [{ id: 'x' }, { itemIds: [] }, { itemIds: ['x'] }, { itemIds: null }, { reason: 'x'.repeat(301) }, { missing: -1 }, { missing: 1.5 }]) expect(await save(bad), JSON.stringify(bad)).toBe(400);
  expect(await save({ itemIds: [crypto.randomUUID()] })).toBe(404);
  expect(await save()).toBe(200);
  // Saying why later changes only that.
  expect(await save({ reason: 'Colors clash', itemIds: [a], name: 'Other' })).toBe(200);
  expect(await seen()).toMatchObject([{ id, name: 'Easy Weekend', reason: 'Colors clash', itemIds: [c, a, b], missing: 0 }]);
  expect(await save({ id: other, itemIds: [b, a], reason: ' Brown with\nblack ' })).toBe(200);
  const sheet = Buffer.from(jpeg).toString('base64');
  const told = async (itemIds: string[]) => (JSON.parse((await (await call('/chat', { itemIds, sheets: [sheet], today: '2026-12-28', messages: [{ role: 'user', text: 'fake:echo' }] })).json() as { text: string }).text) as { now: string }).now.split('newest first:\n').at(-1)!.split('\nMy saved ideas')[0];
  expect(await told([a, b, c])).toBe('- 2, 1 (Brown with black)\n- 3, 1, 2 (Colors clash)');
  // What is left of an outfit is never mistaken for the whole one, also when a piece is only archived.
  await call('/items/archive', { itemIds: [b], archived: true });
  expect(await told([a, b, c])).toBe('- 1, and 1 no longer here (Brown with black)\n- 3, 1, and 1 no longer here (Colors clash)');
  await call('/delete', { itemIds: [c] });
  expect(await seen()).toMatchObject([{ missing: 0 }, { itemIds: [a, b], missing: 1 }]);
  await call('/dislikes/delete', { id: other });
  expect(await seen()).toHaveLength(1);
  await call('/delete', { itemIds: [a, b] });
  expect(await seen()).toEqual([]);
}, 60_000);

test('an outfit with pieces they do not own is suggested, saved, and becomes an outfit', async () => {
  const [a, b, c] = await Promise.all([upload(), upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  await call('/items/details', { itemIds: [b], set: { type: 'Jeans' } });
  const sheet = Buffer.from(jpeg).toString('base64');
  type Piece = { id: string; name: string; type: string; color: string; sleeves: string | null; search: string; products: null };
  type Card = { kind: string; name: string; note: string; itemIds: string[]; unowned: Piece[] };
  const ask = async (...messages: object[]) => (await (await call('/chat', { itemIds: [a, b], sheets: [sheet], today: '2026-12-28', messages })).json()) as { text: string; cards: Card[] };
  const { cards } = await ask({ role: 'user', text: 'fake:ideas' });
  const [shirt, fresh, only] = ['New Shirt', 'All New', 'Only Items'].map((n) => cards.find((x) => x.name === n)!);
  // Types and colors that do not exist are dropped, and only outfits can have pieces to get.
  expect(shirt).toMatchObject({ itemIds: [b], unowned: [{ name: 'Light Blue Oxford Shirt', type: 'Shirt', color: 'Blue', sleeves: 'Long sleeve', search: "men's light blue oxford shirt", products: null }] });
  expect(fresh.itemIds).toEqual([]);
  expect(fresh.unowned.map((u) => [u.type, u.sleeves])).toEqual([['Blazer', null], ['Shirt', 'Long sleeve'], ['Pants', null], ['Shoes', null]]);
  expect(only.unowned).toEqual([]);

  const id: string = crypto.randomUUID();
  type Seen = { ideas: { id: string; itemIds: string[]; unowned: Piece[] }[]; outfits: { id: string; name: string; itemIds: string[] }[]; dislikes: { id: string; itemIds: string[]; unowned: Piece[] }[] };
  const seen = async () => { const s = await (await call('/items')).json() as Seen; return { idea: s.ideas.find((i) => i.id === id), outfit: s.outfits.find((o) => o.id === id), dislike: s.dislikes.find((d) => d.id === id) }; };
  const save = async (over: object = {}) => (await call('/ideas/save', { id, name: 'New Shirt', note: 'x', itemIds: [b], unowned: shirt.unowned, ...over })).status;
  const one = shirt.unowned[0];
  for (const bad of [{ unowned: [] }, { unowned: null }, { name: '' }, { itemIds: null }, { unowned: [one, one] }, { unowned: Array.from({ length: 9 }, () => ({ ...one, id: crypto.randomUUID() })) },
    ...[{ type: 'Spaceship' }, { color: 'Teal' }, { color: 'Blue, Red' }, { sleeves: 'Three' }, { name: ' ' }, { search: '' }, { id: 'x' }, { products: [{ url: 'http://a.example', photo: 'x' }] }].map((u) => ({ unowned: [{ ...one, ...u }] }))]) {
    expect(await save(bad), JSON.stringify(bad)).toBe(400);
  }
  const hat = { ...one, id: crypto.randomUUID(), name: 'Tan Hat', type: 'Hat', color: 'Tan', sleeves: null, search: 'tan hat' };
  expect(await save({ unowned: [one, hat] })).toBe(200);
  expect(await seen()).toMatchObject({ idea: { itemIds: [b], unowned: [one, hat] }, outfit: undefined });

  // Claude is told about it, and about one that was turned down.
  const first = { role: 'user', text: 'fake:ideas' };
  await call('/dislikes/save', { id, name: 'All New', reason: 'Too dressy', itemIds: [], unowned: fresh.unowned.slice(0, 2) });
  expect((await seen()).dislike).toMatchObject({ itemIds: [], unowned: fresh.unowned.slice(0, 2) });
  const echo = JSON.parse((await ask(first, { role: 'assistant', text: 'x', cards }, { role: 'user', text: 'fake:echo' })).text) as { now: string; before: string };
  expect(echo.now).toContain('- Navy Blazer (not owned), White Dress Shirt (not owned) (Too dressy)');
  expect(echo.now).toContain('My saved ideas:\n- New Shirt: 2, Light Blue Oxford Shirt (not owned), Tan Hat (not owned)');
  expect(JSON.parse(echo.before).cards.find((x: Card) => x.name === 'New Shirt').unowned).toEqual([{ name: 'Light Blue Oxford Shirt', type: 'Shirt', color: 'Blue', sleeves: 'Long sleeve', search: "men's light blue oxford shirt" }]);
  // Deleting other clothes does not remove one made only of pieces they do not own.
  await call('/delete', { itemIds: [c] });
  expect((await seen()).dislike).toBeTruthy();
  await call('/dislikes/delete', { id });

  // Each piece they get takes the place of a drawn one. The last one makes it an outfit.
  const fill = async (unownedId: string, itemId: string) => { const r = await call('/ideas/fill', { id, unownedId, itemId }); return [r.status, (await r.json() as { left?: number }).left]; };
  expect(await fill('x', a)).toEqual([400, undefined]);
  expect(await fill(crypto.randomUUID(), a)).toEqual([404, undefined]);
  expect(await fill(hat.id, crypto.randomUUID())).toEqual([404, undefined]);
  expect(await fill(hat.id, a)).toEqual([200, 1]);
  expect(await seen()).toMatchObject({ idea: { itemIds: [b, a], unowned: [one] }, outfit: undefined });
  const old = (await seen()).idea;
  const d = (await itemOf(await upload())).id;
  expect(await fill(one.id, d)).toEqual([200, 0]);
  expect(await seen()).toMatchObject({ idea: undefined, outfit: { name: 'New Shirt', itemIds: [b, a, d] } });
  expect(await fill(one.id, d)).toEqual([404, undefined]);
  // An older backup does not bring the idea back beside the outfit.
  expect((await call('/restore/plans', { ideas: [{ ...old, createdAt: '2026-12-28T00:00:00Z' }] })).status).toBe(200);
  expect((await seen()).idea).toBeUndefined();
  await call('/outfits/delete', { id });
  expect((await call('/restore/plans', { ideas: [{ ...old, createdAt: '2026-12-28T00:00:00Z' }] })).status).toBe(200);
  expect((await seen()).idea).toMatchObject({ itemIds: [b, a], unowned: [one] });
  await call('/ideas/delete', { id });
  expect((await seen()).idea).toBeUndefined();
  await call('/delete', { itemIds: [a, b, d] });
}, 60_000);

test('how a piece fits is saved, follows its type, and reaches the chat', async () => {
  const [a, b, c] = await Promise.all([upload(), upload(), upload()].map(async (p) => (await itemOf(await p)).id));
  type Fit = { id: string; fits: string | null; spots: string | null };
  const now = async (id: string) => { const i = (await items() as unknown as Fit[]).find((x) => x.id === id)!; return [i.fits, i.spots]; };
  const set = async (id: string, to: object) => (await call('/items/details', { itemIds: [id], set: to })).status;
  expect(await set(a, { type: 'Shirt', brand: 'Gap', fits: 'Too big', spots: 'Shoulders, Sleeves' })).toBe(200);
  expect(await now(a)).toEqual(['Too big', 'Shoulders, Sleeves']);
  for (const bad of [{ fits: 'Huge' }, { spots: 'Ears' }, { spots: 'Waist, Waist' }]) expect(await set(a, bad)).toBe(400);
  // Sleeves mean nothing on jeans, and a place means nothing once it fits.
  await set(a, { type: 'Jeans' });
  expect(await now(a)).toEqual(['Too big', null]);
  await set(a, { spots: 'Waist' });
  await set(a, { fits: 'Just right' });
  expect(await now(a)).toEqual(['Just right', null]);
  await set(a, { type: 'Bag' });
  expect(await now(a)).toEqual([null, null]);
  await set(a, { type: 'Shirt' });
  await set(b, { type: 'Shirt', fits: 'Too small', spots: 'Chest' });

  await call('/style', { chest: '40 in', waist: null });
  const sheet = Buffer.from(jpeg).toString('base64');
  type Answer = { text: string; fits: { itemId: string; fits: string; spots: string | null }[] };
  const ask = async (...messages: object[]) => (await (await call('/chat', { itemIds: [a, b], sheets: [sheet], today: '2026-12-28', messages })).json()) as Answer;
  const first = { role: 'user', text: 'fake:fits', photo: sheet, itemIds: [a, b] };
  const { fits } = await ask(first);
  // Places that do not belong to a shirt, repeats, and pieces that are not there are dropped.
  expect(fits).toEqual([{ itemId: a, fits: 'Too big', spots: 'Sleeves, Length' }, { itemId: b, fits: 'Just right', spots: null }]);
  const echo = JSON.parse((await ask(first, { role: 'assistant', text: 'x', cards: [], fits }, { ...first, text: 'fake:echo' })).text);
  expect(echo.about).toBe('In this photo I am wearing pieces 1, 2.');
  expect(echo.pieces[1]).toBe('2. type: Shirt; fits me: Too small: chest');
  expect(echo.now).toContain('Body measurement, chest: 40 in');
  expect(JSON.parse(echo.before).fits).toEqual([{ item: 1, fits: 'Too big', spots: ['Sleeves', 'Length'] }, { item: 2, fits: 'Just right', spots: [] }]);
  // Nothing was changed by the chat. Joining two items takes the whole answer from one of them.
  expect(await now(a)).toEqual([null, null]);
  await call('/items/group', { itemIds: [a, b] });
  expect(await now(a)).toEqual(['Too small', 'Chest']);
  await call('/style', { chest: null });
  await call('/delete', { itemIds: [a, c] });
}, 60_000);

test('a photo of what was worn is private, one a day, and never outlives its day', async () => {
  const send = async (wear: string, expected = 200) => {
    const id = crypto.randomUUID();
    const links = await (await call('/uploads', { id, width: 10, height: 10 })).json() as { fullUrl: string; thumbUrl: string };
    await Promise.all([put(links.fullUrl), put(links.thumbUrl)]);
    expect((await call(`/uploads/${id}/complete`, { wear })).status).toBe(expected);
    return id;
  };
  const item = (await itemOf(await upload())).id;
  const [outfit, one, two]: string[] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await call('/outfits/save', { id: outfit, name: 'Dinner', itemIds: [item] });
  await call('/wears/save', { id: one, outfitId: outfit, wornOn: '2026-12-20', rating: null });
  await call('/wears/save', { id: two, outfitId: outfit, wornOn: '2026-12-21', rating: null });
  const before = (await items()).length;
  const first = await send(one);
  await send(one, 409);
  await send(crypto.randomUUID(), 409);
  const second = await send(two);
  type Seen = { wears: { id: string; photo: { id: string; thumbUrl: string } | null }[] };
  const photos = async () => Object.fromEntries((await (await call('/items')).json() as Seen).wears.filter((w) => [one, two].includes(w.id)).map((w) => [w.id, w.photo]));
  const seen = await photos();
  expect([seen[one]!.id, seen[two]!.id]).toEqual([first, second]);
  // It is not clothing, and it opens only through a signed link.
  expect((await items()).length).toBe(before);
  expect((await fetch(seen[one]!.thumbUrl)).status).toBe(200);
  expect([401, 403]).toContain((await fetch(seen[one]!.thumbUrl.split('?')[0])).status);
  // The files go when the photo is deleted, when the day is removed, and when the outfit or its clothes are deleted.
  await call('/delete', { photoIds: [first] });
  expect((await photos())[one]).toBeNull();
  expect((await fetch(seen[one]!.thumbUrl)).status).toBe(404);
  const again = await send(one);
  const link = async (id: string) => (await (await call(`/photos/${id}/url`)).json() as { url: string }).url;
  const url = await link(again);
  await call('/wears/delete', { id: one });
  expect((await fetch(url)).status).toBe(404);
  await call('/outfits/delete', { id: outfit });
  expect(await photos()).toEqual({ [two]: null });
  expect((await fetch(seen[two]!.thumbUrl)).status).toBe(404);
  const last = await link(await send(two));
  await call('/delete', { itemIds: [item] });
  expect((await fetch(last)).status).toBe(404);
  expect(await photos()).toEqual({});
}, 60_000);

test('the wish list keeps what to buy, and only secure addresses', async () => {
  const item = (await itemOf(await upload())).id;
  const wish = { id: crypto.randomUUID(), name: 'Navy Blazer', note: 'Dresses up jeans.', search: "men's navy blazer", itemIds: [item], products: null };
  const mine = async () => (await (await call('/items')).json() as { wishes: { id: string }[] }).wishes.find((w) => w.id === wish.id);
  const save = async (over: object = {}) => (await call('/wishes/save', { ...wish, ...over })).status;
  expect(await save()).toBe(200);
  expect(await mine()).toMatchObject(wish);
  const product = { name: 'Blazer', store: 'shop.example', price: '$120', url: 'https://shop.example/a', photo: 'https://shop.example/a.jpg' };
  expect(await save({ products: [product] })).toBe(200);
  expect(await mine()).toMatchObject({ products: [product] });
  for (const bad of [{ name: ' ' }, { search: '' }, { itemIds: ['x'] }, { products: 'x' }, { products: [{ ...product, url: 'javascript:alert(1)' }] }, { products: [{ ...product, photo: 'http://shop.example/a.jpg' }] }, { products: [null] }]) {
    expect(await save(bad), JSON.stringify(bad)).toBe(400);
  }
  await call('/delete', { itemIds: [item] });
  expect(await mine()).toMatchObject({ name: 'Navy Blazer', itemIds: [] });
  await call('/wishes/delete', { id: wish.id });
  expect(await mine()).toBeUndefined();
}, 40_000);

test('finding a city', async () => {
  const find = async (name: unknown) => { const r = await call('/places', { name }); return [r.status, ((await r.json()) as { places?: { name: string }[] }).places?.map((p) => p.name)]; };
  const both = ['Springfield, Illinois', 'Springfield, Missouri'];
  expect(await Promise.all(['Springfield', 'Springfield, IL', 'Springfield IL', 'Paris', 'Nowhere'].map(find))).toEqual([[200, both], [200, both], [200, both], [200, ['Paris, Île-de-France, France']], [200, []]]);
  expect((await Promise.all(['Broken', '', 'x'.repeat(81), 5].map(find))).map(([s]) => s)).toEqual([502, 400, 400, 400]);
});

test('signing out ends the session', async () => {
  const { token: t } = await (await call('/sign-in', { email, password }, '')).json() as { token: string };
  expect((await call('/items', undefined, t)).status).toBe(200);
  await call('/sign-out', {}, t);
  expect((await call('/items', undefined, t)).status).toBe(401);
});

// Keep this last: it uses up the sign-ins Neon allows for the next few seconds.
test('many correct sign-ins in a row are never called a wrong password', async () => {
  const all = await Promise.all(Array.from({ length: 9 }, () => call('/sign-in', { email, password }, '').then((r) => r.status)));
  expect(all.filter((x) => x !== 200 && x !== 429)).toEqual([]);
  expect(all).toContain(429);
}, 30_000);
