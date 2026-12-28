import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const BUCKET = 'photos';
const UPLOAD_LINK_SECONDS = 10 * 60;
const VIEW_LINK_SECONDS = 15 * 60;
const SESSION_DAYS = 90;
const MAX_FULL_BYTES = 8 * 1024 * 1024;
const MAX_THUMB_BYTES = 512 * 1024;
const STORAGE_LIMIT_BYTES = 5 * 1024 ** 3;

const origins = (process.env.APP_ORIGINS ?? '').split(',').filter(Boolean);
const authUrl = process.env.NEON_AUTH_BASE_URL!;

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
// Neon closes idle connections when the database sleeps. The next query reconnects.
pool.on('error', (e) => console.warn('idle database connection closed:', e.message));

const s3 = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED',
});

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const viewUrl = (key: string) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: VIEW_LINK_SECONDS });
const putUrl = (key: string) =>
  getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: 'image/jpeg' }), {
    expiresIn: UPLOAD_LINK_SECONDS,
  });

async function transaction<T>(work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('begin');
    const result = await work(db);
    await db.query('commit');
    return result;
  } catch (e) {
    await db.query('rollback').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

type Env = { Variables: { tokenHash: string } };
const app = new Hono<Env>();
const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429 | 502, error: string) => c.json({ error }, status);

async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
}

app.onError((e, c) => {
  console.error(e);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

// Only the app's own address may call this from a browser.
app.use('*', async (c, next) => {
  const origin = c.req.header('origin');
  if (origin && !origins.includes(origin)) return fail(c, 403, 'Not allowed');
  if (origin) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
  }
  c.header('Cache-Control', 'no-store');
  if (c.req.method === 'OPTIONS') {
    c.header('Access-Control-Allow-Headers', 'authorization, content-type');
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Max-Age', '86400');
    return c.body(null, 204);
  }
  await next();
});

app.post('/sign-in', async (c) => {
  const { email, password } = await readBody(c);
  if (typeof email !== 'string' || typeof password !== 'string') return fail(c, 400, 'Enter your email and password');

  const ip = c.req.header('x-forwarded-for')?.split(',').pop()?.trim() ?? 'unknown';
  await pool.query(`delete from sign_in_failures where at < now() - interval '15 minutes'`);
  const { rows: [f] } = await pool.query(
    'select count(*)::int as total, count(*) filter (where ip = $1)::int as mine from sign_in_failures', [ip]);
  if (f.mine >= 10 || f.total >= 100) return fail(c, 429, 'Too many tries. Wait 15 minutes.');

  const res = await fetch(`${authUrl}/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: origins[0] },
    body: JSON.stringify({ email, password }),
  });
  if (res.status >= 500) return fail(c, 502, 'Sign-in is not responding. Try again.');
  const data = res.ok ? ((await res.json()) as { user?: { id?: string } }) : null;
  const { rows: [owner] } = await pool.query('select user_id from app_owner');
  if (!data?.user?.id || !owner || data.user.id !== owner.user_id) {
    await pool.query('insert into sign_in_failures (ip) values ($1)', [ip]);
    return fail(c, 401, 'Wrong email or password');
  }

  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [hash(token), owner.user_id, SESSION_DAYS]);
  await pool.query('delete from sessions where expires_at < now()');
  return c.json({ token });
});

// Everything below needs a valid session that belongs to the owner.
app.use('*', async (c, next) => {
  const token = c.req.header('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
  if (!token) return fail(c, 401, 'Please sign in');
  const tokenHash = hash(token);
  const { rows: [session] } = await pool.query(
    `select s.last_used_at < now() - interval '1 day' as stale
       from sessions s join app_owner o on o.user_id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`, [tokenHash]);
  if (!session) return fail(c, 401, 'Please sign in');
  if (session.stale) {
    await pool.query(
      `update sessions set last_used_at = now(), expires_at = now() + make_interval(days => $2) where token_hash = $1`,
      [tokenHash, SESSION_DAYS]);
  }
  c.set('tokenHash', tokenHash);
  await next();
});

app.post('/sign-out', async (c) => {
  await pool.query('delete from sessions where token_hash = $1', [c.get('tokenHash')]);
  return c.json({ ok: true });
});

app.get('/items', async (c) => {
  const { rows } = await pool.query(
    `select i.id, i.type, i.main_photo_id as "mainPhotoId",
            json_agg(json_build_object('id', p.id, 'thumbKey', p.thumb_key) order by p.created_at, p.id) as photos
       from items i join photos p on p.item_id = i.id and p.uploaded_at is not null
      where i.archived_at is null and i.merged_into is null
      group by i.id order by i.created_at desc, i.id`);
  const { rows: [u] } = await pool.query(
    'select coalesce(sum(full_bytes::bigint + thumb_bytes), 0)::float8 as used from photos where uploaded_at is not null');
  for (const item of rows) {
    item.photos = await Promise.all(
      item.photos.map(async (p: { id: string; thumbKey: string }) => ({ id: p.id, thumbUrl: await viewUrl(p.thumbKey) })));
  }
  return c.json({ items: rows, storage: { used: u.used, limit: STORAGE_LIMIT_BYTES } });
});

app.get('/photos/:id/url', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const { rows: [p] } = await pool.query('select full_key from photos where id = $1 and uploaded_at is not null', [id]);
  if (!p) return fail(c, 404, 'Photo not found');
  return c.json({ url: await viewUrl(p.full_key) });
});

// The phone picks the photo id, so retrying the same photo never creates a second copy.
app.post('/uploads', async (c) => {
  const { id, width, height } = await readBody(c);
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const size = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 && (n as number) <= 4096 ? n : null);
  await pool.query(
    `insert into photos (id, full_key, thumb_key, width, height) values ($1, $2, $3, $4, $5) on conflict (id) do nothing`,
    [id, `full/${id}.jpg`, `thumb/${id}.jpg`, size(width), size(height)]);
  const { rows: [p] } = await pool.query('select full_key, thumb_key, uploaded_at from photos where id = $1', [id]);
  if (p.uploaded_at) return c.json({ done: true });
  return c.json({ done: false, fullUrl: await putUrl(p.full_key), thumbUrl: await putUrl(p.thumb_key) });
});

app.post('/uploads/:id/complete', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const { rows: [p] } = await pool.query('select full_key, thumb_key from photos where id = $1', [id]);
  if (!p) return fail(c, 404, 'Photo not found');
  const head = (key: string) => s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key })).catch((e) => {
    if (e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  });
  const [full, thumb] = await Promise.all([head(p.full_key), head(p.thumb_key)]);
  if (!full?.ContentLength || !thumb?.ContentLength) return fail(c, 409, 'The photo did not finish uploading');
  if (full.ContentLength > MAX_FULL_BYTES || thumb.ContentLength > MAX_THUMB_BYTES) return fail(c, 400, 'Photo is too large');
  await transaction(async (db) => {
    const { rows: [row] } = await db.query('select uploaded_at from photos where id = $1 for update', [id]);
    if (row.uploaded_at) return;
    const itemId = randomUUID();
    await db.query('insert into items (id) values ($1)', [itemId]);
    await db.query('update photos set item_id = $2, full_bytes = $3, thumb_bytes = $4, uploaded_at = now() where id = $1',
      [id, itemId, full.ContentLength, thumb.ContentLength]);
    await db.query('update items set main_photo_id = $2 where id = $1', [itemId, id]);
  });
  return c.json({ ok: true });
});

// "Same item": photos move to the first item. The emptied items are kept, marked as merged.
app.post('/items/group', async (c) => {
  const { itemIds } = await readBody(c);
  const ids = Array.isArray(itemIds) ? [...new Set(itemIds)] : [];
  if (ids.length < 2 || ids.length > 50 || !ids.every(isUuid)) return fail(c, 400, 'Pick at least two photos');
  const ok = await transaction(async (db) => {
    const { rows } = await db.query(
      'select id from items where id = any($1::uuid[]) and archived_at is null and merged_into is null order by id for update', [ids]);
    if (rows.length !== ids.length) return false;
    const [keep, ...rest] = ids;
    await db.query('update photos set item_id = $1 where item_id = any($2::uuid[])', [keep, rest]);
    await db.query('update items set merged_into = $1, main_photo_id = null, updated_at = now() where id = any($2::uuid[])', [keep, rest]);
    await db.query('update items set updated_at = now() where id = $1', [keep]);
    return true;
  });
  return ok ? c.json({ id: ids[0] }) : fail(c, 409, 'Those items changed. Reload and try again.');
});

app.post('/photos/:id/split', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const newId = await transaction(async (db) => {
    const { rows: [p] } = await db.query('select item_id from photos where id = $1 and uploaded_at is not null', [id]);
    if (!p) return null;
    await db.query('select id from items where id = $1 for update', [p.item_id]);
    const { rows: others } = await db.query(
      'select id from photos where item_id = $1 and id <> $2 and uploaded_at is not null order by created_at, id', [p.item_id, id]);
    if (!others.length) return null;
    const itemId = randomUUID();
    await db.query('insert into items (id, main_photo_id) values ($1, $2)', [itemId, id]);
    await db.query('update photos set item_id = $2 where id = $1', [id, itemId]);
    await db.query('update items set main_photo_id = $2, updated_at = now() where id = $1 and main_photo_id = $3', [p.item_id, others[0].id, id]);
    return itemId;
  });
  return newId ? c.json({ id: newId }) : fail(c, 409, 'That photo is already on its own');
});

// Permanent. The app asks the owner to confirm first. An item is removed once its last photo is gone.
app.post('/delete', async (c) => {
  const body = await readBody(c);
  const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v)] : []);
  const photoIds = list(body.photoIds);
  const itemIds = list(body.itemIds);
  const count = photoIds.length + itemIds.length;
  if (!count || count > 200 || ![...photoIds, ...itemIds].every(isUuid)) return fail(c, 400, 'Pick something to delete');
  const deleted = await transaction(async (db) => {
    const { rows: items } = await db.query(
      `select id from items where id = any($1::uuid[]) or id in (select item_id from photos where id = any($2::uuid[]))
        order by id for update`, [itemIds, photoIds]);
    const touched = items.map((i) => i.id);
    const { rows: photos } = await db.query(
      `select id, full_key, thumb_key from photos
        where uploaded_at is not null and (item_id = any($1::uuid[]) or id = any($2::uuid[]))`, [itemIds, photoIds]);
    if (!photos.length) return [];
    const ids = photos.map((p) => p.id);
    await db.query('update items set main_photo_id = null, updated_at = now() where main_photo_id = any($1::uuid[])', [ids]);
    await db.query('update photos set replaces_photo_id = null where replaces_photo_id = any($1::uuid[])', [ids]);
    await db.query('delete from photos where id = any($1::uuid[])', [ids]);
    await db.query(
      `update items i set main_photo_id =
         (select p.id from photos p where p.item_id = i.id and p.uploaded_at is not null order by p.created_at, p.id limit 1)
        where i.id = any($1::uuid[]) and i.main_photo_id is null`, [touched]);
    // Remove emptied items, along with the empty records of anything once merged into them.
    await db.query(
      `with recursive gone as (
         select i.id from items i where i.id = any($1::uuid[]) and not exists (select 1 from photos p where p.item_id = i.id)
         union
         select m.id from items m join gone g on m.merged_into = g.id
       ) delete from items where id in (select id from gone)`, [touched]);
    // Files go last. If this fails, the database change is undone and deleting can be tried again.
    const keys = photos.flatMap((p) => [p.full_key, p.thumb_key]).map((Key: string) => ({ Key }));
    for (let i = 0; i < keys.length; i += 1000) {
      const res = await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys.slice(i, i + 1000), Quiet: true } }));
      if (res.Errors?.length) throw new Error(`Could not delete ${res.Errors.length} photo files`);
    }
    return ids;
  });
  return c.json({ photoIds: deleted });
});

export default app;
