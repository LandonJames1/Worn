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
const put = (url: string) => fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: jpeg });

async function upload() {
  const id = crypto.randomUUID();
  const links = await (await call('/uploads', { id, width: 10, height: 10 })).json() as { fullUrl: string; thumbUrl: string };
  expect((await put(links.fullUrl)).status).toBe(200);
  expect((await put(links.thumbUrl)).status).toBe(200);
  expect((await call(`/uploads/${id}/complete`, {})).status).toBe(200);
  return id;
}
type Items = { items: { id: string; mainPhotoId: string; photos: { id: string; thumbUrl: string }[] }[] };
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
    ['/items/group', { itemIds: [id, id] }], [`/photos/${id}/split`, {}], ['/sign-out', {}], ['/delete', { photoIds: [id] }], ['/unknown'],
  ];
  for (const [path, body] of calls) {
    expect((await call(path, body, '')).status, path).toBe(401);
    expect((await call(path, body, 'A'.repeat(43))).status, path).toBe(401);
  }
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

test('signing out ends the session', async () => {
  const { token: t } = await (await call('/sign-in', { email, password }, '')).json() as { token: string };
  expect((await call('/items', undefined, t)).status).toBe(200);
  await call('/sign-out', {}, t);
  expect((await call('/items', undefined, t)).status).toBe(401);
});
