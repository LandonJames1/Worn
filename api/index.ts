import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { BY_TYPE, FIELDS, SUGGESTED, TEXT_LIMIT, TYPES, allowed, choicesFor, sayColors, sayFit, suits } from '../shared/lists';
import type { ByType, Field, Suggestion } from '../shared/lists';
import { MONTHLY_LIMIT_DOLLARS, NOTHING, VERSION, claudeReady, explain, suggestDetails } from './claude';
import type { PhotoKind, Usage } from './claude';
import { chat } from './chat';
import { findProducts } from './products';
import { MOST_CHARS, MOST_PHOTOS, MOST_SEARCH, MOST_SHEETS, PER_SHEET } from '../shared/chat';
import type { ChatMessage } from '../shared/chat';
import { findPlaces, forecast } from './weather';
import type { Place } from '../shared/weather';
import { MOST_REASON, MOST_UNOWNED, RATINGS, timesWorn } from '../shared/plans';
import type { Dislike, Idea, Outfit, Plans, Trip, Unowned, Wear, Wish } from '../shared/plans';
import type { Product } from '../shared/shop';
import type { Backup, BackupItem, BackupLook, BackupPhoto } from '../shared/backup';
import { LOOKS_PER_SHEET, MOST_GROUPS, MOST_GROUP_NAME, MOST_LOOKS, MOST_NOTE, MOST_PREFERENCES, NO_STYLE, STYLE, sameGroup } from '../shared/style';
import type { Style } from '../shared/style';

const BUCKET = 'photos';
const UPLOAD_LINK_SECONDS = 10 * 60;
const VIEW_LINK_SECONDS = 15 * 60;
const SESSION_DAYS = 90;
const MAX_FULL_BYTES = 8 * 1024 * 1024;
const MAX_THUMB_BYTES = 512 * 1024;
const MAX_ASK_CHARS = 1_500_000;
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
  getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: key.endsWith('.png') ? 'image/png' : 'image/jpeg' }), {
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
const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503, error: string) => c.json({ error }, status);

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
  // Neon pauses sign-ins for a few seconds after several in a row. That says nothing about the password.
  if (res.status === 429) return fail(c, 429, 'Too many sign-ins at once. Wait 10 seconds and try again.');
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

// A photo is current unless a newer one replaced it. Replaced photos are kept and listed under the newer one.
const REPLACED = '(select n.replaces_photo_id from photos n where n.replaces_photo_id is not null)';
type Version = { id: string; replaces: string | null };
function versionsOf<T extends Version>(photo: T, all: T[]): T[] {
  const chain = [photo];
  for (let p = all.find((x) => x.id === photo.replaces); p; p = all.find((x) => x.id === p!.replaces)) chain.push(p);
  return chain;
}
type Db = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> };

// Finds a photo in an active item, and locks that item so two changes cannot collide.
async function lockPhoto(db: Db, id: string) {
  const { rows: [item] } = await db.query(
    `select id, main_photo_id from items where id = (select item_id from photos where id = $1 and uploaded_at is not null)
        and merged_into is null and archived_at is null for update`, [id]);
  if (!item) return null;
  const { rows: photos } = await db.query(
    'select id, kind, replaces_photo_id as replaces from photos where item_id = $1 order by created_at, id', [item.id]);
  const photo = photos.find((p) => p.id === id);
  if (!photo) return null;
  const heads = photos.filter((p) => !photos.some((n) => n.replaces === p.id));
  return { item, photos, photo, heads, current: heads.includes(photo) };
}

// Keeps every main photo valid: in the item, current, and neither a label nor an open photo unless there is nothing else.
const fixMain = (db: Db, itemIds: string[]) => db.query(
  `update items i set main_photo_id = (
     select p.id from photos p where p.item_id = i.id and p.uploaded_at is not null and p.id not in ${REPLACED}
      order by p.kind = 'label', p.kind = 'open', p.created_at, p.id limit 1)
    where i.id = any($1::uuid[]) and i.merged_into is null and not exists (
      select 1 from photos p where p.id = i.main_photo_id and p.item_id = i.id and p.id not in ${REPLACED}
         and (p.kind = 'garment' or not exists (select 1 from photos g where g.item_id = i.id and g.kind = 'garment')))`, [itemIds]);

// Outfits and trips. An item that was grouped into another is shown as the item it became part of,
// so undoing "Same item" also puts outfits and trips back as they were.
type WearPhoto = { id: string; width: number | null; height: number | null; cutout: boolean; thumb: string; mask: string | null };
type Planned = Omit<Plans, 'wears'> & { wears: (Wear & { photo: WearPhoto | null })[] };
async function plans(): Promise<Planned> {
  const [merged, outfits, trips, wears, wishes, dislikes, ideas] = await Promise.all([
    pool.query('select id, merged_into from items where merged_into is not null'),
    pool.query(
      `select id, name, to_json(created_at) #>> '{}' as "createdAt",
              array(select item_id::text from outfit_items where outfit_id = o.id order by position, item_id) as "itemIds"
         from outfits o order by created_at desc, id`),
    pool.query(
      `select id, destination, start_date::text as "startDate", end_date::text as "endDate", to_json(created_at) #>> '{}' as "createdAt",
              array(select outfit_id::text from trip_outfits where trip_id = t.id order by position, outfit_id) as "outfitIds",
              array(select item_id::text from trip_items where trip_id = t.id order by position, item_id) as "itemIds",
              array(select item_id::text from trip_packed where trip_id = t.id order by item_id) as "packedIds"
         from trips t order by created_at desc, id`),
    pool.query(
      `select id, outfit_id as "outfitId", name, worn_on::text as "wornOn", rating, to_json(created_at) #>> '{}' as "createdAt",
              array(select item_id::text from wear_items where wear_id = w.id order by position, item_id) as "itemIds",
              (select json_build_object('id', p.id, 'width', p.width, 'height', p.height, 'cutout', p.mask_key is not null, 'thumb', p.thumb_key, 'mask', p.thumb_mask_key)
                 from wear_photos x join photos p on p.id = x.photo_id where x.wear_id = w.id) as photo
         from wears w order by worn_on desc, created_at desc, id`),
    pool.query(
      `select id, name, note, search, products, to_json(created_at) #>> '{}' as "createdAt",
              array(select item_id::text from wish_items where wish_id = w.id order by position, item_id) as "itemIds"
         from wishes w order by created_at desc, id`),
    pool.query(
      `select id, name, reason, unowned, to_json(created_at) #>> '{}' as "createdAt", pieces - (select count(*)::int from dislike_items where dislike_id = d.id) as missing,
              array(select item_id::text from dislike_items where dislike_id = d.id order by position, item_id) as "itemIds"
         from dislikes d order by created_at desc, id`),
    pool.query(
      `select id, name, note, unowned, to_json(created_at) #>> '{}' as "createdAt",
              array(select item_id::text from idea_items where idea_id = i.id order by position, item_id) as "itemIds"
         from ideas i order by created_at desc, id`),
  ]);
  const into = new Map<string, string>(merged.rows.map((r) => [r.id, r.merged_into]));
  const now = (ids: string[]) => [...new Set(ids.map((id) => {
    while (into.has(id)) id = into.get(id)!;
    return id;
  }))];
  return {
    outfits: outfits.rows.map((o) => ({ ...o, itemIds: now(o.itemIds) })),
    trips: trips.rows.map((t) => ({ ...t, itemIds: now(t.itemIds), packedIds: now(t.packedIds).sort() })),
    wears: wears.rows.map((w) => ({ ...w, itemIds: now(w.itemIds) })),
    wishes: wishes.rows.map((w) => ({ ...w, itemIds: now(w.itemIds) })),
    dislikes: dislikes.rows.map((d) => ({ ...d, itemIds: now(d.itemIds) })),
    ideas: ideas.rows.map((i) => ({ ...i, itemIds: now(i.itemIds) })),
  };
}

// My style: what the owner says about themselves, and photos of outfits they like, oldest first.
async function myStyle(db: Db = pool): Promise<Style> {
  return (await db.query(`select ${STYLE.join(', ')} from style`)).rows[0] ?? NO_STYLE;
}
type LookRow = BackupLook & { note: string | null; groups: string[]; thumb: string; mask: string | null };
async function myLooks(): Promise<LookRow[]> {
  return (await pool.query(
    `select p.id, l.note, l.groups, p.width, p.height, p.mask_key is not null as cutout, to_json(l.created_at) #>> '{}' as "createdAt", p.thumb_key as thumb, p.thumb_mask_key as mask
       from looks l join photos p on p.id = l.photo_id order by l.created_at, p.id`)).rows;
}

async function spentThisMonth(): Promise<number> {
  const { rows: [r] } = await pool.query(`select coalesce(sum(dollars), 0) as spent from ai_usage where at >= date_trunc('month', now())`);
  return r.spent;
}

// What Claude suggests for each item, and which photos it has not been asked about yet. A label wins over a guess from the garment.
async function suggestions(itemId: string | null = null) {
  const { rows } = await pool.query(
    `select i.id, i.main_photo_id as main, coalesce(max(s.asked_at) filter (where s.answered_at is not null) > i.updated_at, false) as news,
            json_agg(json_build_object('id', p.id, 'kind', p.kind, 'current', p.id not in ${REPLACED}, 'answer',
              case when s.answered_at is not null and s.kind = p.kind and s.version = case p.kind when 'label' then ${VERSION.label} else ${VERSION.garment} end then json_build_object(${SUGGESTED.map((f) => `'${f}', s.${f}`).join(', ')}) end)
              order by p.created_at, p.id) as photos
       from items i join photos p on p.item_id = i.id and p.uploaded_at is not null left join suggestions s on s.photo_id = p.id
      where i.merged_into is null and i.archived_at is null and ($1::uuid is null or i.id = $1)
      group by i.id`, [itemId]);
  type P = { id: string; kind: string; current: boolean; answer: Suggestion | null };
  return new Map(rows.map((i) => {
    const labels = (i.photos as P[]).filter((p) => p.kind === 'label' && p.current);
    const garments = (i.photos as P[]).filter((p) => p.kind === 'garment');
    const garment = garments.find((p) => p.id === i.main && p.answer) ?? garments.find((p) => p.answer);
    const answers = [...labels, garment].map((p) => p?.answer).filter((a) => !!a);
    const suggestion = answers.length ? { ...NOTHING } : null;
    if (suggestion) for (const f of SUGGESTED) suggestion[f] = answers.find((a) => a[f])?.[f] ?? null;
    const toAsk = [
      ...(garment ? [] : garments.filter((p) => p.id === i.main)),
      ...labels.filter((p) => !p.answer),
    ].map((p) => p.id);
    // What Claude judged by eye. If that was accepted, a label may still correct it.
    const guess = { brand: garment?.answer?.brand ?? null, material: garment?.answer?.material ?? null };
    return [i.id as string, { suggestion, guess, toAsk, news: i.news as boolean }];
  }));
}

app.get('/items', async (c) => {
  const { rows } = await pool.query(
    `select i.id, ${FIELDS.map((f) => `i.${f}`).join(', ')}, i.main_photo_id as "mainPhotoId",
            i.archived_at is not null as archived,
            json_agg(json_build_object('id', p.id, 'width', p.width, 'height', p.height, 'thumb', p.thumb_key, 'mask', p.thumb_mask_key,
                       'kind', p.kind, 'replaces', p.replaces_photo_id) order by p.created_at, p.id) as photos
       from items i join photos p on p.item_id = i.id and p.uploaded_at is not null
      where i.merged_into is null
      group by i.id order by i.created_at desc, i.id`);
  const { rows: [u] } = await pool.query(
    `select coalesce(sum(full_bytes::bigint + thumb_bytes + mask_bytes + thumb_mask_bytes), 0)::float8 as used
       from photos where uploaded_at is not null`);
  type Row = Version & { width: number | null; height: number | null; thumb: string; mask: string | null; kind: string };
  const view = async (p: Row) => ({
    id: p.id, kind: p.kind, width: p.width, height: p.height,
    thumbUrl: await viewUrl(p.thumb), thumbMaskUrl: p.mask && (await viewUrl(p.mask)),
  });
  const [suggested, planned] = await Promise.all([suggestions(), plans()]);
  const worn = timesWorn(planned.wears);
  for (const item of rows) {
    item.worn = worn.get(item.id) ?? null;
    Object.assign(item, suggested.get(item.id) ?? { suggestion: null, guess: null, toAsk: [], news: false });
    const all: Row[] = item.photos;
    const replaced = new Set(all.map((p) => p.replaces));
    const chains = all.filter((p) => !replaced.has(p.id)).map((p) => versionsOf(p, all));
    // A replacement takes the place of the photo it replaced. Labels go last.
    const place = (chain: Row[]) => (chain[0].kind === 'label' ? all.length : 0) + Math.min(...chain.map((p) => all.indexOf(p)));
    chains.sort((a, b) => place(a) - place(b));
    item.photos = await Promise.all(chains.map(async ([p, ...earlier]) => ({ ...(await view(p)), earlier: await Promise.all(earlier.map(view)) })));
  }
  const looks = await Promise.all((await myLooks()).map(async (p) => ({
    id: p.id, note: p.note, groups: p.groups, width: p.width, height: p.height, thumbUrl: await viewUrl(p.thumb), thumbMaskUrl: p.mask && (await viewUrl(p.mask)),
  })));
  const wears = await Promise.all(planned.wears.map(async ({ photo: p, ...w }) => ({
    ...w, photo: p && { id: p.id, width: p.width, height: p.height, thumbUrl: await viewUrl(p.thumb), thumbMaskUrl: p.mask && (await viewUrl(p.mask)) },
  })));
  return c.json({ items: rows, ...planned, wears, style: await myStyle(), looks, storage: { used: u.used, limit: STORAGE_LIMIT_BYTES },
    ai: { ready: claudeReady, spent: await spentThisMonth(), limit: MONTHLY_LIMIT_DOLLARS } });
});

app.get('/photos/:id/url', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const { rows: [p] } = await pool.query(
    'select full_key, mask_key, thumb_key, thumb_mask_key from photos where id = $1 and uploaded_at is not null', [id]);
  if (!p) return fail(c, 404, 'Photo not found');
  const link = async (key: string | null) => (key ? viewUrl(key) : null);
  return c.json({
    url: await link(p.full_key), maskUrl: await link(p.mask_key),
    thumbUrl: await link(p.thumb_key), thumbMaskUrl: await link(p.thumb_mask_key),
  });
});

const pixels = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 && (n as number) <= 4096 ? (n as number) : null);

async function startUpload(id: string, width: unknown, height: unknown, cutout: boolean) {
  const key = (kind: string) => (cutout ? `${kind}/${id}.png` : null);
  await pool.query(
    `insert into photos (id, full_key, thumb_key, mask_key, thumb_mask_key, width, height)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (id) do update set mask_key = excluded.mask_key, thumb_mask_key = excluded.thumb_mask_key,
       width = excluded.width, height = excluded.height
     where photos.uploaded_at is null`,
    [id, `full/${id}.jpg`, `thumb/${id}.jpg`, key('mask'), key('thumb-mask'), pixels(width), pixels(height)]);
  const { rows: [p] } = await pool.query(
    'select full_key, thumb_key, mask_key, thumb_mask_key, uploaded_at from photos where id = $1', [id]);
  if (p.uploaded_at) return { done: true };
  const link = async (k: string | null) => (k ? putUrl(k) : null);
  return {
    done: false, fullUrl: await link(p.full_key), thumbUrl: await link(p.thumb_key),
    maskUrl: await link(p.mask_key), thumbMaskUrl: await link(p.thumb_mask_key),
  };
}

// Checks that every file of a photo has arrived. Gives their sizes, in the order full, thumb, mask, thumb mask.
async function arrived(id: string): Promise<{ sizes: number[] } | { error: string; status: 400 | 404 | 409 }> {
  const { rows: [p] } = await pool.query('select full_key, thumb_key, mask_key, thumb_mask_key from photos where id = $1', [id]);
  if (!p) return { error: 'Photo not found', status: 404 };
  // A file this photo does not need counts as 0. A missing one is null.
  const size = async (key: string | null) => {
    if (!key) return 0;
    try {
      return (await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }))).ContentLength || null;
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  };
  const sizes = await Promise.all([p.full_key, p.thumb_key, p.mask_key, p.thumb_mask_key].map(size));
  if (!sizes.every((n) => n !== null)) return { error: 'The photo did not finish uploading', status: 409 };
  const [full, thumb, mask, thumbMask] = sizes;
  if (Math.max(full, mask) > MAX_FULL_BYTES || Math.max(thumb, thumbMask) > MAX_THUMB_BYTES) return { error: 'Photo is too large', status: 400 };
  return { sizes };
}

// The photo id comes from the photo's contents, so adding the same photo twice never creates a second copy.
app.post('/uploads', async (c) => {
  const { id, width, height, cutout } = await readBody(c);
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  return c.json(await startUpload(id, width, height, cutout === true));
});

// Names of groups, tidied. One that only differs in capitals from a group that exists is that group.
function readGroups(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.every((g) => typeof g === 'string')) return null;
  const names = v.map((g) => text(g).replace(/\s+/g, ' ')).filter((g, i, all) => g && all.findIndex((x) => sameGroup(x, g)) === i);
  return names.length <= MOST_GROUPS && names.every((g) => g.length <= MOST_GROUP_NAME) ? names : null;
}
async function knownGroups(db: Db, names: string[]) {
  const { rows } = await db.query('select distinct unnest(groups) as name from looks');
  return names.map((g) => (rows as { name: string }[]).find((r) => sameGroup(r.name, g))?.name ?? g);
}

// Adds a photo to the outfits the owner likes, not to the closet. A backup also sends its note and date.
async function addLook(id: string, sizes: number[], look: unknown): Promise<string | null> {
  const { note, createdAt, groups } = (typeof look === 'object' ? look : {}) as { note?: unknown; createdAt?: unknown; groups?: unknown };
  const date = typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt)) ? createdAt : null;
  return transaction(async (db) => {
    // Several photos arrive at once. They are counted one at a time, so the limit holds.
    await db.query('lock table looks in share row exclusive mode');
    const { rows: [row] } = await db.query('select uploaded_at from photos where id = $1 for update', [id]);
    if (row?.uploaded_at) return null;
    if ((await db.query('select count(*)::int as n from looks')).rows[0].n >= MOST_LOOKS) return `My style holds up to ${MOST_LOOKS} photos`;
    await db.query('update photos set full_bytes = $2, thumb_bytes = $3, mask_bytes = $4, thumb_mask_bytes = $5, uploaded_at = now() where id = $1', [id, ...sizes]);
    await db.query('insert into looks (photo_id, note, created_at, groups) values ($1, $2, coalesce($3::timestamptz, clock_timestamp()), $4)', [id, text(note).slice(0, MOST_NOTE) || null, date, await knownGroups(db, readGroups(groups ?? []) ?? [])]);
    return null;
  });
}

// A new photo becomes its own item, unless it is sent with an item to join or a photo to replace.
app.post('/uploads/:id/complete', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const { itemId: joins, kind, replaces, look, wear } = await readBody(c);
  if (wear !== undefined && !isUuid(wear)) return fail(c, 400, 'Bad photo');
  if ((joins !== undefined && !isUuid(joins)) || (replaces !== undefined && !isUuid(replaces))) return fail(c, 400, 'Bad item');
  const files = await arrived(id);
  if ('error' in files) return fail(c, files.status, files.error);
  if (look) {
    const problem = await addLook(id, files.sizes, look);
    return problem ? fail(c, 409, problem) : c.json({ ok: true });
  }
  if (wear) {
    // A photo of the owner in what they wore. One for each day an outfit was worn.
    const added = await transaction(async (db) => {
      const { rows: [day] } = await db.query('select id from wears where id = $1 for update', [wear]);
      const { rows: [row] } = await db.query('select uploaded_at from photos where id = $1 for update', [id]);
      const { rows: [has] } = await db.query('select photo_id from wear_photos where wear_id = $1', [wear]);
      if (!day || !row || has || row.uploaded_at) return has?.photo_id === id;
      await db.query('update photos set full_bytes = $2, thumb_bytes = $3, mask_bytes = $4, thumb_mask_bytes = $5, uploaded_at = now() where id = $1', [id, ...files.sizes]);
      await db.query('insert into wear_photos (photo_id, wear_id) values ($1, $2)', [id, wear]);
      return true;
    });
    return added ? c.json({ ok: true }) : fail(c, 409, 'That day already has a photo, or is no longer here');
  }
  const ok = await transaction(async (db) => {
    const { rows: [row] } = await db.query('select uploaded_at from photos where id = $1 for update', [id]);
    if (!row) return false;
    if (row.uploaded_at) return true;
    const save = (itemId: string, photoKind = 'garment', old: string | null = null) => db.query(
      `update photos set item_id = $2, full_bytes = $3, thumb_bytes = $4, mask_bytes = $5, thumb_mask_bytes = $6,
              kind = $7, replaces_photo_id = $8, uploaded_at = now()
        where id = $1`, [id, itemId, ...files.sizes, photoKind, old]);
    if (isUuid(replaces)) {
      const at = await lockPhoto(db, replaces);
      if (!at?.current) return false;
      await save(at.item.id, at.photo.kind, replaces);
      if (at.item.main_photo_id === replaces) await db.query('update items set main_photo_id = $2 where id = $1', [at.item.id, id]);
      return true;
    }
    if (isUuid(joins)) {
      const { rows: [item] } = await db.query(
        'select id from items where id = $1 and merged_into is null and archived_at is null for update', [joins]);
      if (!item) return false;
      await save(joins, kind === 'label' ? 'label' : 'garment');
      await fixMain(db, [joins]);
      return true;
    }
    const itemId = randomUUID();
    await db.query('insert into items (id) values ($1)', [itemId]);
    await save(itemId);
    await db.query('update items set main_photo_id = $2 where id = $1', [itemId, id]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 409, 'That item changed. Reload and try again.');
});

// Changes only the fields that are sent. An empty value clears that field.
app.post('/items/details', async (c) => {
  const body = await readBody(c);
  const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds)] : [];
  if (!ids.length || ids.length > 200 || !ids.every(isUuid)) return fail(c, 400, 'Pick at least one item');
  const sent = body.set && typeof body.set === 'object' ? (body.set as Record<string, unknown>) : {};
  const set: [Field, string | null][] = [];
  for (const field of FIELDS) {
    if (!(field in sent)) continue;
    const raw = sent[field];
    if (raw !== null && typeof raw !== 'string') return fail(c, 400, `Check the ${field}`);
    const value = raw?.trim() || null;
    if (value && !allowed(field, value)) return fail(c, 400, `Check the ${field}`);
    set.push([field, value]);
  }
  if (!set.length) return fail(c, 400, 'Nothing to change');
  // Accepting a suggestion only fills blanks. If a detail was entered in the meantime, that one stays.
  // "over" names an earlier guess that a label corrects. It is replaced only if it is still exactly that guess.
  const onlyBlank = body.onlyBlank === true;
  const over = body.over && typeof body.over === 'object' ? (body.over as Record<string, unknown>) : {};
  const olds = set.map(([f]) => (typeof over[f] === 'string' ? over[f] : null));
  if (ids.length > 1 && !body.onlyBlank && set.some(([f, v]) => f === 'name' && v)) return fail(c, 400, 'Name one item at a time');
  const changed = await transaction(async (db) => {
    // Field names come from the fixed list above, never from the request.
    const { rowCount } = await db.query(
      `update items set ${set.map(([f], i) => (onlyBlank ? `${f} = case when ${f} is null or ${f} = $${i + 2 + set.length} then $${i + 2} else ${f} end` : `${f} = $${i + 2}`)).join(', ')}, updated_at = now()
        where id = any($1::uuid[]) and merged_into is null and archived_at is null`, [ids, ...set.map(([, v]) => v), ...(onlyBlank ? olds : [])]);
    // A shirt's fit or sleeves mean nothing once it is marked as a bag.
    const pairs = (field: ByType) => TYPES.flatMap((t) => choicesFor(field, t).map((v) => `${t}/${v}`));
    await db.query(
      `update items set fit = case when type || '/' || fit = any($2) then fit end, sleeves = case when type || '/' || sleeves = any($3) then sleeves end,
              fits = case when type || '/' || fits = any($4) then fits end
        where id = any($1::uuid[]) and merged_into is null and archived_at is null and type is not null`, [ids, pairs('fit'), pairs('sleeves'), pairs('fits')]);
    // Where it is off only means something next to "Too small" or "Too big".
    await db.query(
      `update items set spots = null where id = any($1::uuid[]) and merged_into is null and archived_at is null and spots is not null
          and (fits is null or fits = 'Just right' or type is not null and exists (select 1 from unnest(string_to_array(spots, ', ')) s where type || '/' || s <> all($2)))`, [ids, pairs('spots')]);
    return rowCount;
  });
  return c.json({ changed });
});

// Asks Claude about one photo, once. The answer is stored as a suggestion and never changes the item.
app.post('/suggestions', async (c) => {
  const { photoId, image } = await readBody(c);
  // The app sends a small JPEG, which always starts with these characters.
  if (!isUuid(photoId) || typeof image !== 'string' || image.length > MAX_ASK_CHARS || !/^\/9j\/[\w+/]*=*$/.test(image)) return fail(c, 400, 'Bad photo');
  if (!claudeReady) return fail(c, 503, 'Claude is not set up yet');
  const { rows: [photo] } = await pool.query('select item_id as "itemId", kind from photos where id = $1 and uploaded_at is not null', [photoId]);
  const item = photo && (await suggestions(photo.itemId)).get(photo.itemId);
  if (!item) return fail(c, 404, 'That photo does not need suggestions');
  const reply = async () => c.json({ suggestion: (await suggestions(photo.itemId)).get(photo.itemId)?.suggestion ?? null });
  if (!item.toAsk.includes(photoId)) return reply();
  if (await spentThisMonth() >= MONTHLY_LIMIT_DOLLARS) return fail(c, 503, `Suggestions are paused until next month, because $${MONTHLY_LIMIT_DOLLARS} has been used.`);
  // Claims the photo first, so two phones asking at once pay only once. A claim that never got an answer expires.
  // A photo is asked about again only if it was marked as a label since, or stopped being one.
  const { rowCount: claimed } = await pool.query(
    `insert into suggestions (photo_id, kind, version) values ($1, $2, $3)
     on conflict (photo_id) do update set asked_at = now(), answered_at = null, kind = excluded.kind, version = excluded.version
       where suggestions.kind is distinct from excluded.kind or suggestions.version <> excluded.version
          or (suggestions.answered_at is null and suggestions.asked_at < now() - interval '2 minutes')`, [photoId, photo.kind, VERSION[photo.kind as PhotoKind]]);
  if (!claimed) return reply();
  const answer = (s: Suggestion) => pool.query(
    `update suggestions set ${SUGGESTED.map((f, i) => `${f} = $${i + 3}`).join(', ')}, answered_at = now() where photo_id = $1 and kind = $2`,
    [photoId, photo.kind, ...SUGGESTED.map((f) => s[f])]);
  try {
    const { suggestion, usage } = await suggestDetails(image, photo.kind);
    await pool.query('insert into ai_usage (purpose, model, input_tokens, output_tokens, dollars) values ($1, $2, $3, $4, $5)',
      [photo.kind === 'label' ? 'label' : 'details', usage.model, usage.input, usage.output, usage.dollars]);
    await answer(suggestion);
  } catch (e) {
    const { error, blank } = explain(e);
    if (!blank) {
      console.warn('Claude request failed:', e instanceof Error ? e.message : e);
      await pool.query('delete from suggestions where photo_id = $1 and answered_at is null', [photoId]);
      return fail(c, 503, error);
    }
    await answer(NOTHING);
  }
  return reply();
});

// Clears what was suggested for an item. It is not asked about again.
app.post('/suggestions/dismiss', async (c) => {
  const { itemId } = await readBody(c);
  if (!isUuid(itemId)) return fail(c, 400, 'Bad item');
  await pool.query(
    `update suggestions set ${SUGGESTED.map((f) => `${f} = null`).join(', ')}
      where answered_at is not null and photo_id in (select id from photos where item_id = $1)`, [itemId]);
  return c.json({ ok: true });
});

app.post('/photos/:id/main', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const ok = await transaction(async (db) => {
    const at = await lockPhoto(db, id);
    if (!at?.current || at.photo.kind !== 'garment') return false;
    await db.query('update items set main_photo_id = $2, updated_at = now() where id = $1', [at.item.id, id]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 404, 'That photo cannot be the main photo');
});

app.post('/photos/:id/kind', async (c) => {
  const id = c.req.param('id');
  const { kind } = await readBody(c);
  if (!isUuid(id) || !['garment', 'label', 'open'].includes(kind as string)) return fail(c, 400, 'Bad photo');
  const ok = await transaction(async (db) => {
    const at = await lockPhoto(db, id);
    if (!at?.current) return false;
    if (kind !== 'garment' && !at.heads.some((p) => p.id !== id && p.kind === 'garment')) return false;
    // Only one photo shows the piece open.
    if (kind === 'open') await db.query(`update photos set kind = 'garment' where item_id = $1 and kind = 'open'`, [at.item.id]);
    await db.query('update photos set kind = $2 where id = any($1::uuid[])', [versionsOf(at.photo, at.photos).map((p) => p.id), kind]);
    await fixMain(db, [at.item.id]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 409, 'An item needs at least one other photo of the piece');
});

// Goes back to an earlier photo. The one it takes over from is kept as an earlier photo in turn.
app.post('/photos/:id/use', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const ok = await transaction(async (db) => {
    const at = await lockPhoto(db, id);
    if (!at) return false;
    if (at.current) return true;
    const head = at.heads.find((h) => versionsOf(h, at.photos).includes(at.photo))!;
    await db.query('update photos set replaces_photo_id = $2 where replaces_photo_id = $1', [id, at.photo.replaces]);
    await db.query('update photos set replaces_photo_id = $2, kind = $3 where id = $1', [id, head.id, head.kind]);
    if (at.item.main_photo_id === head.id) await db.query('update items set main_photo_id = $2 where id = $1', [at.item.id, id]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 404, 'Photo not found');
});

app.post('/items/archive', async (c) => {
  const { itemIds, archived } = await readBody(c);
  const ids = Array.isArray(itemIds) ? [...new Set(itemIds)] : [];
  if (!ids.length || ids.length > 200 || !ids.every(isUuid) || typeof archived !== 'boolean') return fail(c, 400, 'Pick at least one item');
  const { rowCount } = await pool.query(
    `update items set archived_at = case when $2 then coalesce(archived_at, now()) end, updated_at = now()
      where id = any($1::uuid[]) and merged_into is null`, [ids, archived]);
  return c.json({ changed: rowCount });
});

// "Same item": photos move to the first item. Its blank details are filled from the others, never replaced.
// The emptied items are kept and marked as merged, so this can be undone.
app.post('/items/group', async (c) => {
  const { itemIds } = await readBody(c);
  const ids = Array.isArray(itemIds) ? [...new Set(itemIds)] : [];
  if (ids.length < 2 || ids.length > 50 || !ids.every(isUuid)) return fail(c, 400, 'Pick at least two items');
  const groupingId = await transaction(async (db) => {
    const { rows } = await db.query(
      `select id, main_photo_id, ${FIELDS.join(', ')} from items
        where id = any($1::uuid[]) and archived_at is null and merged_into is null order by id for update`, [ids]);
    if (rows.length !== ids.length) return null;
    const [keep, ...rest] = ids.map((id) => rows.find((r) => r.id === id));
    const { rows: photos } = await db.query('select id, item_id from photos where item_id = any($1::uuid[])', [rest.map((r) => r.id)]);
    const filled: Partial<Record<Field, string>> = {};
    for (const f of FIELDS) {
      // Where it is off belongs to the same answer as how it fits, so both come from one item.
      if (f === 'spots') {
        const from = keep.fits ? null : rest.find((r) => r.fits && suits('fits', r.fits, keep.type ?? filled.type));
        if (from?.spots && suits(f, from.spots, keep.type ?? filled.type)) filled.spots = from.spots;
        continue;
      }
      const value = keep[f] ? null : rest.find((r) => r[f] && suits(f, r[f], keep.type ?? filled.type))?.[f];
      if (value) filled[f] = value;
    }
    const names = Object.keys(filled) as Field[];
    await db.query(
      `update items set ${names.map((f, i) => `${f} = $${i + 2}, `).join('')}updated_at = now() where id = $1`,
      [keep.id, ...names.map((f) => filled[f])]);
    await db.query('update photos set item_id = $1 where item_id = any($2::uuid[])', [keep.id, rest.map((r) => r.id)]);
    await db.query('update items set merged_into = $1, main_photo_id = null, updated_at = now() where id = any($2::uuid[])',
      [keep.id, rest.map((r) => r.id)]);
    const id = randomUUID();
    const members = rest.map((r) => ({
      itemId: r.id, mainPhotoId: r.main_photo_id, photoIds: photos.filter((p) => p.item_id === r.id).map((p) => p.id),
    }));
    await db.query('insert into groupings (id, keep_id, filled, members) values ($1, $2, $3, $4)',
      [id, keep.id, JSON.stringify(filled), JSON.stringify(members)]);
    return id;
  });
  return groupingId ? c.json({ id: ids[0], undoId: groupingId }) : fail(c, 409, 'Those items changed. Reload and try again.');
});

app.post('/groupings/:id/undo', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Nothing to undo');
  const ok = await transaction(async (db) => {
    const { rows: [g] } = await db.query('select keep_id, filled, members from groupings where id = $1 for update', [id]);
    if (!g) return false;
    const { rows: [keep] } = await db.query('select id from items where id = $1 and merged_into is null and archived_at is null for update', [g.keep_id]);
    if (!keep) return false;
    const members = g.members as { itemId: string; mainPhotoId: string; photoIds: string[] }[];
    const moving = members.flatMap((m) => m.photoIds);
    const { rows: here } = await db.query('select id, replaces_photo_id as replaces from photos where item_id = $1', [g.keep_id]);
    const present = new Set(here.map((p) => p.id));
    const stays = here.filter((p) => !moving.includes(p.id));
    // A photo and the one it replaced must never end up in different items.
    if (here.some((p) => p.replaces && moving.includes(p.id) !== moving.includes(p.replaces))) return false;
    // If photos were split out or deleted since, there is no longer one clear state to return to.
    if (!moving.every((p) => present.has(p)) || !stays.length) return false;
    for (const m of members) {
      await db.query('update photos set item_id = $1 where id = any($2::uuid[])', [m.itemId, m.photoIds]);
      await db.query('update items set merged_into = null, main_photo_id = $2, updated_at = now() where id = $1', [m.itemId, m.mainPhotoId]);
    }
    for (const f of FIELDS) {
      if (g.filled[f]) await db.query(`update items set ${f} = null where id = $1 and ${f} = $2`, [g.keep_id, g.filled[f]]);
    }
    await fixMain(db, [g.keep_id, ...members.map((m) => m.itemId)]);
    await db.query('delete from groupings where id = $1', [id]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 409, 'This can no longer be undone. Open the item and use Split out.');
});

app.post('/photos/:id/split', async (c) => {
  const id = c.req.param('id');
  if (!isUuid(id)) return fail(c, 400, 'Bad photo');
  const newId = await transaction(async (db) => {
    const at = await lockPhoto(db, id);
    if (!at?.current || at.heads.length < 2) return null;
    const itemId = randomUUID();
    await db.query('insert into items (id, main_photo_id) values ($1, $2)', [itemId, id]);
    await db.query(`update photos set item_id = $2, kind = 'garment' where id = any($1::uuid[])`,
      [versionsOf(at.photo, at.photos).map((p) => p.id), itemId]);
    await fixMain(db, [at.item.id]);
    return itemId;
  });
  return newId ? c.json({ id: newId }) : fail(c, 409, 'That photo is already on its own');
});

// Removes photos and items, inside a transaction. Gives the ids of every photo that went.
async function erase(db: Db, photoIds: string[], itemIds: string[]): Promise<string[]> {
  const { rows: items } = await db.query(
    `select id from items where id = any($1::uuid[]) or id in (select item_id from photos where id = any($2::uuid[]))
      order by id for update`, [itemIds, photoIds]);
  const touched = items.map((i) => i.id);
  const { rows: photos } = await db.query(
    `with recursive gone as (
       select id, replaces_photo_id from photos where uploaded_at is not null and (item_id = any($1::uuid[]) or id = any($2::uuid[]))
       union
       select p.id, p.replaces_photo_id from photos p join gone g on p.id = g.replaces_photo_id
     ) select id, full_key, thumb_key, mask_key, thumb_mask_key from photos where id in (select id from gone)`, [itemIds, photoIds]);
  if (!photos.length) return [];
  const ids = photos.map((p) => p.id);
  await db.query('update items set main_photo_id = null, updated_at = now() where main_photo_id = any($1::uuid[])', [ids]);
  await db.query('update photos set replaces_photo_id = null where replaces_photo_id = any($1::uuid[])', [ids]);
  await db.query('delete from photos where id = any($1::uuid[])', [ids]);
  await fixMain(db, touched);
  // Remove emptied items, along with the empty records of anything once merged into them.
  await db.query(
    `with recursive gone as (
       select i.id from items i where i.id = any($1::uuid[]) and not exists (select 1 from photos p where p.item_id = i.id)
       union
       select m.id from items m join gone g on m.merged_into = g.id
     ) delete from items where id in (select id from gone)`, [touched]);
  // A day with none of its clothes left says nothing, so it goes, along with its photo.
  const { rows: alone } = await db.query(
    `delete from photos where id in (select x.photo_id from wear_photos x where not exists (select 1 from wear_items i where i.wear_id = x.wear_id))
     returning id, full_key, thumb_key, mask_key, thumb_mask_key`);
  photos.push(...alone);
  ids.push(...alone.map((p) => p.id));
  await db.query('delete from wears w where not exists (select 1 from wear_items i where i.wear_id = w.id)');
  await db.query("delete from dislikes d where unowned = '[]' and not exists (select 1 from dislike_items i where i.dislike_id = d.id)");
  // Files go last. If this fails, the database change is undone and deleting can be tried again.
  const keys = photos.flatMap((p) => [p.full_key, p.thumb_key, p.mask_key, p.thumb_mask_key]).filter(Boolean).map((Key: string) => ({ Key }));
  for (let i = 0; i < keys.length; i += 1000) {
    const res = await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys.slice(i, i + 1000), Quiet: true } }));
    if (res.Errors?.length) throw new Error(`Could not delete ${res.Errors.length} photo files`);
  }
  return ids;
}

// Permanent. The app asks the owner to confirm first. Deleting a photo also deletes the earlier ones it replaced.
// An item is removed once its last photo is gone.
app.post('/delete', async (c) => {
  const body = await readBody(c);
  const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v)] : []);
  const photoIds = list(body.photoIds) as string[];
  const itemIds = list(body.itemIds) as string[];
  const count = photoIds.length + itemIds.length;
  if (!count || count > 200 || ![...photoIds, ...itemIds].every(isUuid)) return fail(c, 400, 'Pick something to delete');
  return c.json({ photoIds: await transaction((db) => erase(db, photoIds, itemIds)) });
});

// Everything needed to rebuild the closet, except the photo files, which the app downloads one by one.
app.get('/export', async (c) => {
  const { rows } = await pool.query(
    `select i.id, ${FIELDS.map((f) => `i.${f}`).join(', ')}, i.main_photo_id as "mainPhotoId",
            to_json(i.created_at) #>> '{}' as "createdAt", to_json(i.archived_at) #>> '{}' as "archivedAt",
            json_agg(json_build_object('id', p.id, 'kind', p.kind, 'width', p.width, 'height', p.height, 'cutout', p.mask_key is not null,
                       'replaces', p.replaces_photo_id, 'createdAt', p.created_at) order by p.created_at, p.id) as photos
       from items i join photos p on p.item_id = i.id and p.uploaded_at is not null
      where i.merged_into is null
      group by i.id order by i.created_at, i.id`);
  const looks = (await myLooks()).map(({ thumb: _t, mask: _m, ...look }) => look);
  const planned = await plans();
  const wears = planned.wears.map(({ photo, ...w }) => {
    if (!photo) return { ...w, photo };
    const { thumb: _t, mask: _m, ...kept } = photo;
    return { ...w, photo: kept };
  });
  return c.json({ app: 'Worn', version: 10, savedAt: new Date().toISOString(), items: rows, ...planned, wears, style: await myStyle(), looks } satisfies Backup);
});

// Reads one item from a backup, or gives null if anything about it is not as expected.
function readItem(v: unknown): BackupItem | null {
  const i = v as BackupItem;
  const date = (d: unknown) => typeof d === 'string' && d.length < 40 && !Number.isNaN(Date.parse(d));
  if (!i || typeof i !== 'object' || !isUuid(i.id) || !date(i.createdAt) || !(i.archivedAt === null || date(i.archivedAt))) return null;
  if (!Array.isArray(i.photos) || !i.photos.length || i.photos.length > 200) return null;
  if (!FIELDS.every((f) => i[f] == null || (typeof i[f] === 'string' && i[f].length <= TEXT_LIMIT))) return null;
  const ids = new Set(i.photos.map((p) => p?.id));
  const replaced = i.photos.map((p) => p?.replaces).filter(Boolean);
  if (ids.size !== i.photos.length || new Set(replaced).size !== replaced.length || !ids.has(i.mainPhotoId)) return null;
  for (const p of i.photos) {
    if (!isUuid(p?.id) || !date(p.createdAt) || !['garment', 'label', 'open'].includes(p.kind) || typeof p.cutout !== 'boolean') return null;
    if (p.replaces !== null && (!ids.has(p.replaces) || p.replaces === p.id)) return null;
  }
  // Each photo must lead back from a current one, which rules out loops.
  const heads = i.photos.filter((p) => !replaced.includes(p.id));
  if (heads.flatMap((p) => versionsOf(p, i.photos)).length !== i.photos.length) return null;
  return i;
}

// Which photos of a backed up item to bring back. None if the item is still here, or its photos all are.
async function toRestore(db: Db, item: BackupItem): Promise<BackupPhoto[]> {
  if ((await db.query('select 1 from items where id = $1', [item.id])).rows.length) return [];
  const { rows } = await db.query('select id from photos where id = any($1::uuid[]) and uploaded_at is not null', [item.photos.map((p) => p.id)]);
  return item.photos.filter((p) => !rows.some((r) => r.id === p.id));
}

// Restoring only adds what is missing. It never changes an item or photo that is already here.
app.post('/restore/start', async (c) => {
  const item = readItem((await readBody(c)).item);
  if (!item) return fail(c, 400, 'This item in the backup is damaged');
  const photos = await toRestore(pool, item);
  return c.json({ photos: await Promise.all(photos.map(async (p) => ({ id: p.id, ...(await startUpload(p.id, p.width, p.height, p.cutout)) }))) });
});

app.post('/restore/finish', async (c) => {
  const item = readItem((await readBody(c)).item);
  if (!item) return fail(c, 400, 'This item in the backup is damaged');
  const photos = await toRestore(pool, item);
  const sizes = new Map<string, number[]>();
  for (const p of photos) {
    const files = await arrived(p.id);
    if ('error' in files) return fail(c, files.status, files.error);
    sizes.set(p.id, files.sizes);
  }
  const restored = await transaction(async (db) => {
    // Checked again now that nothing else can change these photos.
    await db.query('select id from photos where id = any($1::uuid[]) order by id for update', [item.photos.map((p) => p.id)]);
    const now = (await toRestore(db, item)).filter((p) => sizes.has(p.id));
    if (!now.length) return 0;
    const { rowCount } = await db.query(
      `insert into items (id, created_at, archived_at, ${FIELDS.join(', ')}) values ($1, $2, $3, ${FIELDS.map((_, i) => `$${i + 4}`).join(', ')})
       on conflict (id) do nothing`, [item.id, item.createdAt, item.archivedAt, ...FIELDS.map((f) => item[f]?.trim() || null)]);
    if (!rowCount) return 0;
    const back = new Set(now.map((p) => p.id));
    for (const p of now) {
      await db.query(
        `update photos set item_id = $2, full_bytes = $3, thumb_bytes = $4, mask_bytes = $5, thumb_mask_bytes = $6,
                kind = $7, replaces_photo_id = $8, created_at = $9, uploaded_at = now()
          where id = $1`, [p.id, item.id, ...sizes.get(p.id)!, p.kind, p.replaces && back.has(p.replaces) ? p.replaces : null, p.createdAt]);
    }
    if (back.has(item.mainPhotoId)) await db.query('update items set main_photo_id = $2 where id = $1', [item.id, item.mainPhotoId]);
    await fixMain(db, [item.id]);
    return now.length;
  });
  return c.json({ photos: restored });
});

const idList = (v: unknown, most: number): string[] | null =>
  (Array.isArray(v) && v.length <= most && v.every(isUuid) ? [...new Set(v as string[])] : null);
const isDay = (v: unknown) => v === null || (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v));
const isJpeg = (s: unknown): s is string => typeof s === 'string' && s.length <= MAX_ASK_CHARS && /^\/9j\/[\w+/]*=*$/.test(s);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

// Checks a chat from the phone: questions and answers in turn, ending with a question. Chats are not stored.
function readChat(v: unknown): ChatMessage[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 400 || v.length % 2 === 0) return null;
  const read = v.map((m, i): ChatMessage | null => {
    const said = text(m?.text);
    if (i % 2 === 0) {
      if (m?.role !== 'user' || !said || said.length > MOST_CHARS || (m.photo && !isJpeg(m.photo))) return null;
      // An app that has not updated yet sends one itemId.
      return { role: 'user', text: said, photo: m.photo || null, itemIds: idList(m.itemIds ?? (m.itemId ? [m.itemId] : []), 100) ?? [] };
    }
    if (m?.role !== 'assistant' || said.length > 20_000 || !Array.isArray(m.cards) || m.cards.length > 50) return null;
    const cards = (m.cards as Record<string, unknown>[]).map((k) => ({
      kind: k?.kind === 'outfit' ? 'outfit' as const : 'items' as const, name: text(k?.name).slice(0, 80), note: text(k?.note).slice(0, 1000), itemIds: idList(k?.itemIds, 1000) ?? [], unowned: readUnowned(k?.unowned) ?? [],
    }));
    const t = m.trip as Record<string, unknown> | null | undefined;
    const day = (d: unknown) => (typeof d === 'string' && isDay(d) ? d : null);
    const trip = t ? { tripId: isUuid(t.tripId) ? t.tripId : null, destination: text(t.destination).slice(0, 80), startDate: day(t.startDate), endDate: day(t.endDate), itemIds: idList(t.itemIds, 1000) ?? [] } : null;
    const buy = (Array.isArray(m.buy) ? m.buy.slice(0, 3) as Record<string, unknown>[] : []).map((b) => ({
      name: text(b?.name).slice(0, 80), note: text(b?.note).slice(0, 1000), search: text(b?.search).slice(0, MOST_SEARCH), itemIds: idList(b?.itemIds, 1000) ?? [],
    }));
    const fits = (Array.isArray(m.fits) ? m.fits.slice(0, 100) as Record<string, unknown>[] : []).flatMap((f) => {
      const [fit, spots] = [text(f?.fits), text(f?.spots)];
      return isUuid(f?.itemId) && allowed('fits', fit) ? [{ itemId: f.itemId, fits: fit, spots: spots && allowed('spots', spots) ? spots : null }] : [];
    });
    return { role: 'assistant', text: said, cards, trip, remember: text(m.remember).slice(0, MOST_NOTE) || null, buy, fits };
  });
  if (read.filter((m) => m?.role === 'user' && m.photo).length > MOST_PHOTOS) return null;
  return read.every((m) => m !== null) ? read : null;
}

// My style. Only what is sent is changed, and an empty value clears it.
function readStyle(v: Record<string, unknown>): Partial<Style> | null {
  const read: Partial<Style> = {};
  for (const f of STYLE) {
    if (!(f in v)) continue;
    if (v[f] !== null && typeof v[f] !== 'string') return null;
    const value = text(v[f]);
    if (value.length > (f === 'preferences' ? MOST_PREFERENCES : TEXT_LIMIT)) return null;
    read[f] = value || null;
  }
  return read;
}
// Field names come from the fixed list in shared/style.ts. Restoring only fills blanks.
async function saveStyle(db: Db, style: Partial<Style>, onlyBlank = false) {
  const fields = STYLE.filter((f) => f in style);
  await db.query('insert into style default values on conflict do nothing');
  if (fields.length) await db.query(`update style set ${fields.map((f, i) => `${f} = ${onlyBlank ? `coalesce(${f}, $${i + 1})` : `$${i + 1}`}`).join(', ')}, updated_at = now()`, fields.map((f) => style[f]));
}
app.post('/style', async (c) => {
  const style = readStyle(await readBody(c));
  if (!style) return fail(c, 400, 'That is too long to save');
  await transaction((db) => saveStyle(db, style));
  return c.json({ style: await myStyle() });
});
app.post('/restore/style', async (c) => {
  const style = readStyle(await readBody(c));
  if (!style) return fail(c, 400, 'My style in the backup is damaged');
  await transaction((db) => saveStyle(db, style, true));
  return c.json({ ok: true });
});
// Adds one line to the preferences. What is already there stays as it is.
app.post('/style/remember', async (c) => {
  const line = text((await readBody(c)).text).replace(/\s+/g, ' ');
  if (!line || line.length > MOST_NOTE) return fail(c, 400, 'Nothing to save');
  const fits = await transaction(async (db) => {
    await saveStyle(db, {});
    const was = (await db.query('select preferences from style for update')).rows[0].preferences as string | null;
    if (was?.split('\n').includes(line)) return true;
    const next = [was, line].filter(Boolean).join('\n');
    if (next.length > MOST_PREFERENCES) return false;
    await saveStyle(db, { preferences: next });
    return true;
  });
  return fits ? c.json({ style: await myStyle() }) : fail(c, 409, 'Your preferences are full. Shorten them in My style first.');
});
app.post('/looks/note', async (c) => {
  const { id, note, groups } = await readBody(c);
  // Without groups, they stay as they are.
  const names = groups === undefined ? undefined : readGroups(groups);
  if (!isUuid(id) || text(note).length > MOST_NOTE || names === null) return fail(c, 400, 'That could not be saved');
  const found = await transaction(async (db) => {
    await db.query('lock table looks in share row exclusive mode');
    return (await db.query('update looks set note = $2, groups = coalesce($3::text[], groups) where photo_id = $1', [id, text(note) || null, names ? await knownGroups(db, names) : null])).rowCount;
  });
  return found ? c.json({ ok: true }) : fail(c, 404, 'Photo not found');
});
// Puts several photos in a group, or takes them out of it. The photos stay either way.
app.post('/looks/group', async (c) => {
  const { ids, name, remove } = await readBody(c);
  const list = idList(ids, MOST_LOOKS);
  const [group] = readGroups([name]) ?? [];
  if (!list?.length || !group) return fail(c, 400, 'Enter a name for the group');
  const ok = await transaction(async (db) => {
    await db.query('lock table looks in share row exclusive mode');
    const [known] = await knownGroups(db, [group]);
    if (remove === true) {
      await db.query('update looks set groups = array_remove(groups, $2) where photo_id = any($1::uuid[])', [list, known]);
      return true;
    }
    const { rows } = await db.query('select 1 from looks where photo_id = any($1::uuid[]) and not $2 = any(groups) and cardinality(groups) >= $3', [list, known, MOST_GROUPS]);
    if (rows.length) return false;
    await db.query('update looks set groups = array_append(groups, $2) where photo_id = any($1::uuid[]) and not $2 = any(groups)', [list, known]);
    return true;
  });
  return ok ? c.json({ ok: true }) : fail(c, 409, `A photo can be in up to ${MOST_GROUPS} groups`);
});
// Renames a group. Giving it the name of another group joins the two.
app.post('/looks/group/rename', async (c) => {
  const { from, to } = await readBody(c);
  const [old] = readGroups([from]) ?? [];
  const [next] = readGroups([to]) ?? [];
  if (!old || !next) return fail(c, 400, 'Enter a name for the group');
  await transaction(async (db) => {
    await db.query('lock table looks in share row exclusive mode');
    const [was] = await knownGroups(db, [old]);
    const known = sameGroup(old, next) ? next : (await knownGroups(db, [next]))[0];
    await db.query('update looks set groups = case when $2 = any(array_remove(groups, $1)) then array_remove(groups, $1) else array_replace(groups, $1, $2) end where $1 = any(groups)', [was, known]);
  });
  return c.json({ ok: true });
});

function readPlace(v: unknown): Place | null {
  const p = v as Place | null;
  const name = text(p?.name);
  const within = (n: unknown, most: number) => typeof n === 'number' && Math.abs(n) <= most;
  return p && name && name.length <= 200 && within(p.latitude, 90) && within(p.longitude, 180) ? { name, latitude: p.latitude, longitude: p.longitude } : null;
}
// Finds cities by name. The one that is picked is kept on the phone, not here.
app.post('/places', async (c) => {
  const typed = text((await readBody(c)).name);
  if (typed.length < 2 || typed.length > TEXT_LIMIT) return fail(c, 400, 'Enter a city');
  try {
    return c.json({ places: await findPlaces(typed) });
  } catch (e) {
    console.warn('City search failed:', e instanceof Error ? e.message : e);
    return fail(c, 502, 'The weather service is not responding. Try again in a minute.');
  }
});
// Chat still works without the forecast.
async function weatherAt(place: Place | null) {
  if (!place) return 'Weather: they have not picked their city.';
  try {
    return `Weather in ${place.name}:\n${await forecast(place)}`;
  } catch (e) {
    console.warn('Forecast failed:', e instanceof Error ? e.message : e);
    return `They live in ${place.name}. The forecast could not be loaded just now.`;
  }
}

// Real examples of something to buy, with photos from stores. Only the search words leave the app.
app.post('/products', async (c) => {
  const words = text((await readBody(c)).search).replace(/\s+/g, ' ');
  if (!words || words.length > MOST_SEARCH) return fail(c, 400, 'Nothing to look for');
  if (!claudeReady) return fail(c, 503, 'Claude is not set up yet');
  if (await spentThisMonth() >= MONTHLY_LIMIT_DOLLARS) return fail(c, 503, `Photos are paused until next month, because $${MONTHLY_LIMIT_DOLLARS} has been used.`);
  try {
    const products = await findProducts(words, (u) => pool.query('insert into ai_usage (purpose, model, input_tokens, output_tokens, dollars) values ($1, $2, $3, $4, $5)',
      ['products', u.model, u.input, u.output, u.dollars]));
    return c.json({ products, spent: await spentThisMonth() });
  } catch (e) {
    console.warn('Product search failed:', e instanceof Error ? e.message : e);
    return fail(c, 503, explain(e).error);
  }
});

app.post('/chat', async (c) => {
  const body = await readBody(c);
  const itemIds = idList(body.itemIds, MOST_SHEETS * PER_SHEET);
  const messages = readChat(body.messages);
  const sheets = body.sheets as string[];
  // An app from before My style does not send these.
  const lookIds = idList(body.lookIds ?? [], MOST_LOOKS);
  const lookSheets = (body.lookSheets ?? []) as string[];
  const place = readPlace(body.place);
  if (!itemIds || !messages || (body.place && !place) || !body.today || !isDay(body.today) || !Array.isArray(sheets) || sheets.length !== Math.ceil(itemIds.length / PER_SHEET)
    || !sheets.every(isJpeg) || !lookIds || !Array.isArray(lookSheets) || lookSheets.length !== Math.ceil(lookIds.length / LOOKS_PER_SHEET) || !lookSheets.every(isJpeg)) return fail(c, 400, 'That message could not be sent');
  if (!claudeReady) return fail(c, 503, 'Claude is not set up yet');
  if (await spentThisMonth() >= MONTHLY_LIMIT_DOLLARS) return fail(c, 503, `Chat is paused until next month, because $${MONTHLY_LIMIT_DOLLARS} has been used.`);
  const [{ rows }, guesses, { outfits, trips, wears, dislikes, ideas }, weather, style, looks] = await Promise.all([
    pool.query(`select id, ${FIELDS.join(', ')} from items where id = any($1::uuid[]) and merged_into is null and archived_at is null`, [itemIds]),
    suggestions(), plans(), weatherAt(place), myStyle(), myLooks(),
  ]);
  // What the owner entered, then what Claude guessed for the blanks, marked as a guess.
  const known = new Map<string, string>(rows.map((i) => [i.id, FIELDS.flatMap((f) => {
    if (f === 'spots') return [];
    if (f === 'fits') return i.fits ? [`fits me: ${sayFit(i)}`] : [];
    const value = i[f] ?? guesses.get(i.id)?.suggestion?.[f];
    return value ? [`${f}: ${f === 'color' ? sayColors(value) : value}${i[f] ? '' : '?'}`] : [];
  }).join('; ') || 'No details yet']));

  const ask = async () => {
    try {
      const paid = (u: Usage) => pool.query('insert into ai_usage (purpose, model, input_tokens, output_tokens, dollars) values ($1, $2, $3, $4, $5)',
        ['chat', u.model, u.input, u.output, u.dollars]);
      const { answer, refused } = await chat({ itemIds, sheets, messages, paid, today: body.today as string, weather, known, types: new Map(rows.map((i) => [i.id, i.type ?? guesses.get(i.id)?.suggestion?.type ?? null])), outfits, trips, wears, dislikes, ideas, style, lookSheets,
        looks: lookIds.map((id) => looks.find((l) => l.id === id) ?? null) });
      const spent = await spentThisMonth();
      return answer ? { ...answer, spent } : { error: refused ? 'Claude would not answer that. Try asking another way.' : 'Claude did not finish its answer. Try again.', spent };
    } catch (e) {
      console.warn('Claude chat failed:', e instanceof Error ? e.message : e);
      return { error: explain(e).error };
    }
  };
  // An iPhone gives up on a request that stays silent for a minute. Spaces keep it open and are ignored when the answer is read.
  const encoder = new TextEncoder();
  let beat: ReturnType<typeof setInterval>;
  return c.body(new ReadableStream({
    async start(out) {
      const send = (s: string) => { try { out.enqueue(encoder.encode(s)); } catch { /* The phone went away. */ } };
      send(' ');
      beat = setInterval(() => send(' '), 5000);
      const answer = await ask();
      clearInterval(beat);
      send(JSON.stringify(answer));
      try { out.close(); } catch { /* Already closed. */ }
    },
    cancel() { clearInterval(beat); },
  }), 200, { 'content-type': 'application/json' });
});

function readOutfit(v: unknown): Omit<Outfit, 'createdAt'> | null {
  const o = (v ?? {}) as Outfit;
  const itemIds = idList(o.itemIds, 100);
  if (!isUuid(o.id) || !itemIds || (o.name != null && typeof o.name !== 'string') || text(o.name).length > TEXT_LIMIT) return null;
  return { id: o.id, name: text(o.name) || null, itemIds };
}
function readTrip(v: unknown): Omit<Trip, 'createdAt' | 'packedIds'> | null {
  const t = (v ?? {}) as Trip;
  const [itemIds, outfitIds] = [idList(t.itemIds, 1000), idList(t.outfitIds, 200)];
  const destination = text(t.destination);
  if (!isUuid(t.id) || !itemIds || !outfitIds || !destination || destination.length > TEXT_LIMIT) return null;
  if (!isDay(t.startDate) || !isDay(t.endDate) || (t.startDate && t.endDate && t.endDate < t.startDate)) return null;
  return { id: t.id, destination, startDate: t.startDate, endDate: t.endDate, itemIds, outfitIds };
}

function readWear(v: unknown): Omit<Wear, 'createdAt' | 'name' | 'itemIds'> | null {
  const w = (v ?? {}) as Wear;
  if (!isUuid(w.id) || (w.outfitId != null && !isUuid(w.outfitId)) || !w.wornOn || !isDay(w.wornOn)) return null;
  if (w.rating != null && !(typeof w.rating === 'string' && Object.hasOwn(RATINGS, w.rating))) return null;
  return { id: w.id, outfitId: w.outfitId ?? null, wornOn: w.wornOn, rating: w.rating ?? null };
}
// What was found in stores. Only secure addresses are kept, because the app opens them.
function readProducts(v: unknown): Product[] | null | undefined {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length > 10) return undefined;
  const address = (a: unknown) => typeof a === 'string' && a.length <= 3000 && /^https:\/\/[^\s]+$/.test(a) && URL.canParse(a);
  if (!v.every((p) => address(p?.url) && address(p?.photo))) return undefined;
  return v.map((p) => ({ name: text(p.name).slice(0, 300), store: text(p.store).slice(0, 200), price: text(p.price).slice(0, 60) || null, url: p.url, photo: p.photo }));
}
// Pieces they do not own. Every word is checked, because the app draws and searches with them.
function readUnowned(v: unknown): Unowned[] | null {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > MOST_UNOWNED) return null;
  const read = v.map((u): Unowned | null => {
    const [name, search, products] = [text(u?.name), text(u?.search), readProducts(u?.products)];
    if (!isUuid(u?.id) || !name || name.length > TEXT_LIMIT || !search || search.length > MOST_SEARCH || products === undefined) return null;
    if (typeof u.type !== 'string' || !allowed('type', u.type) || typeof u.color !== 'string' || !allowed('color', u.color) || u.color.includes(',')) return null;
    if (u.sleeves != null && !choicesFor('sleeves', u.type).includes(u.sleeves)) return null;
    return { id: u.id, name, type: u.type, color: u.color, sleeves: u.sleeves ?? null, search, products };
  });
  return read.every((u) => u !== null) && new Set(read.map((u) => u.id)).size === read.length ? read : null;
}
function readWish(v: unknown): Omit<Wish, 'createdAt'> | null {
  const w = (v ?? {}) as Wish;
  const [name, note, search, itemIds, products] = [text(w.name), text(w.note), text(w.search), idList(w.itemIds, 100), readProducts(w.products)];
  if (!isUuid(w.id) || !name || name.length > TEXT_LIMIT || note.length > 1000 || !search || search.length > MOST_SEARCH || !itemIds || products === undefined) return null;
  return { id: w.id, name, note, search, itemIds, products };
}

// Links in a list, in order. Anything deleted in the meantime is left out. Names are fixed here, never from a request.
const link = (db: Db, table: string, owner: string, column: string, source: string, id: string, ids: string[]) => db.query(
  `insert into ${table} (${owner}, ${column}, position)
   select $1, x.id, x.n from unnest($2::uuid[]) with ordinality as x(id, n) join ${source} s on s.id = x.id
   on conflict do nothing`, [id, ids]);

async function saveOutfit(db: Db, o: Omit<Outfit, 'createdAt'>) {
  await db.query('insert into outfits (id, name) values ($1, $2) on conflict (id) do update set name = excluded.name, updated_at = now()', [o.id, o.name]);
  await db.query('delete from outfit_items where outfit_id = $1', [o.id]);
  await link(db, 'outfit_items', 'outfit_id', 'item_id', 'items', o.id, o.itemIds);
}
async function saveTrip(db: Db, t: Omit<Trip, 'createdAt' | 'packedIds'>) {
  await db.query(
    `insert into trips (id, destination, start_date, end_date) values ($1, $2, $3, $4)
     on conflict (id) do update set destination = excluded.destination, start_date = excluded.start_date, end_date = excluded.end_date, updated_at = now()`,
    [t.id, t.destination, t.startDate, t.endDate]);
  await db.query('delete from trip_outfits where trip_id = $1', [t.id]);
  await db.query('delete from trip_items where trip_id = $1', [t.id]);
  await link(db, 'trip_outfits', 'trip_id', 'outfit_id', 'outfits', t.id, t.outfitIds);
  await link(db, 'trip_items', 'trip_id', 'item_id', 'items', t.id, t.itemIds);
}

app.post('/outfits/save', async (c) => {
  const outfit = readOutfit(await readBody(c));
  if (!outfit?.itemIds.length) return fail(c, 400, 'Pick at least one item');
  await transaction((db) => saveOutfit(db, outfit));
  return c.json({ id: outfit.id });
});
app.post('/trips/save', async (c) => {
  const trip = readTrip(await readBody(c));
  if (!trip) return fail(c, 400, 'Check the destination and dates');
  await transaction((db) => saveTrip(db, trip));
  return c.json({ id: trip.id });
});
// Deleting an outfit or trip never deletes clothes.
for (const table of ['outfits', 'trips', 'wears', 'wishes', 'dislikes', 'ideas']) {
  app.post(`/${table}/delete`, async (c) => {
    const { id } = await readBody(c);
    if (!isUuid(id)) return fail(c, 400, 'Nothing to delete');
    const photoIds = await transaction(async (db) => {
      // Photos of the owner go with the day they belong to, and with its outfit, because nothing would show them any longer.
      const { rows } = await db.query('select x.photo_id as id from wear_photos x join wears w on w.id = x.wear_id where w.id = $1 or w.outfit_id = $1', [id]);
      await db.query(`delete from ${table} where id = $1`, [id]);
      return rows.length ? erase(db, rows.map((r) => r.id), []) : [];
    });
    return c.json({ ok: true, photoIds });
  });
}
// "Wore this". A new one copies the outfit's pieces. Sending it again changes the day or how they liked it, and nothing else.
app.post('/wears/save', async (c) => {
  const wear = readWear(await readBody(c));
  // The phone can be a day ahead of the server, and never more.
  if (!wear || wear.wornOn > new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10)) return fail(c, 400, 'Check the day');
  const result = await transaction(async (db) => {
    const { rows: [old] } = await db.query('select outfit_id from wears where id = $1 for update', [wear.id]);
    // The lock keeps two taps at once from both getting through.
    const { rows: [outfit] } = await db.query('select id, name from outfits where id = $1 for update', [old ? old.outfit_id : wear.outfitId]);
    if (outfit && (await db.query('select 1 from wears where outfit_id = $1 and worn_on = $2 and id <> $3', [outfit.id, wear.wornOn, wear.id])).rows.length) return 'twice';
    if (old) {
      await db.query('update wears set worn_on = $2, rating = $3 where id = $1', [wear.id, wear.wornOn, wear.rating]);
      return 'ok';
    }
    if (!outfit || !(await db.query('select 1 from outfit_items where outfit_id = $1', [outfit.id])).rows.length) return 'gone';
    await db.query('insert into wears (id, outfit_id, name, worn_on, rating) values ($1, $2, $3, $4, $5)', [wear.id, outfit.id, outfit.name, wear.wornOn, wear.rating]);
    await db.query('insert into wear_items (wear_id, item_id, position) select $1, item_id, position from outfit_items where outfit_id = $2', [wear.id, outfit.id]);
    return 'ok';
  });
  if (result === 'twice') return fail(c, 409, 'Already marked as worn that day');
  return result === 'ok' ? c.json({ id: wear.id }) : fail(c, 404, 'That outfit is no longer here');
});

async function saveWish(db: Db, w: Omit<Wish, 'createdAt'>) {
  await db.query(
    `insert into wishes (id, name, note, search, products) values ($1, $2, $3, $4, $5)
     on conflict (id) do update set name = excluded.name, note = excluded.note, search = excluded.search, products = excluded.products`,
    [w.id, w.name, w.note, w.search, w.products && JSON.stringify(w.products)]);
  await db.query('delete from wish_items where wish_id = $1', [w.id]);
  await link(db, 'wish_items', 'wish_id', 'item_id', 'items', w.id, w.itemIds);
}
app.post('/wishes/save', async (c) => {
  const wish = readWish(await readBody(c));
  if (!wish) return fail(c, 400, 'That could not be saved');
  await transaction((db) => saveWish(db, wish));
  return c.json({ id: wish.id });
});

// "Not for me" on an outfit Claude suggested. Sending it again changes only why.
function readDislike(v: unknown): Omit<Dislike, 'createdAt'> | null {
  const d = (v ?? {}) as Dislike;
  const [name, reason, itemIds, missing, unowned] = [text(d.name), text(d.reason), idList(d.itemIds, 100), d.missing ?? 0, readUnowned(d.unowned)];
  if (!isUuid(d.id) || name.length > TEXT_LIMIT || reason.length > MOST_REASON || !itemIds || !unowned || !(itemIds.length + unowned.length) || !Number.isInteger(missing) || missing < 0 || missing > 100) return null;
  return { id: d.id, name: name || null, reason: reason || null, itemIds, missing, unowned };
}
async function saveDislike(db: Db, d: Omit<Dislike, 'createdAt'>): Promise<boolean> {
  if ((await db.query('update dislikes set reason = $2 where id = $1 returning id', [d.id, d.reason])).rows.length) return true;
  if (!d.unowned.length && !(await db.query('select 1 from items where id = any($1::uuid[])', [d.itemIds])).rows.length) return false;
  const { rows } = await db.query('insert into dislikes (id, name, reason, pieces, unowned) values ($1, $2, $3, $4, $5) on conflict do nothing returning id', [d.id, d.name, d.reason, d.itemIds.length + d.missing, JSON.stringify(d.unowned)]);
  if (rows.length) await link(db, 'dislike_items', 'dislike_id', 'item_id', 'items', d.id, d.itemIds);
  return true;
}
app.post('/dislikes/save', async (c) => {
  const dislike = readDislike(await readBody(c));
  if (!dislike) return fail(c, 400, 'That could not be saved');
  return await transaction((db) => saveDislike(db, dislike)) ? c.json({ id: dislike.id }) : fail(c, 404, 'Those clothes are no longer here');
});

// An outfit with pieces they do not own yet.
function readIdea(v: unknown): Omit<Idea, 'createdAt'> | null {
  const i = (v ?? {}) as Idea;
  const [name, note, itemIds, unowned] = [text(i.name), text(i.note), idList(i.itemIds, 100), readUnowned(i.unowned)];
  if (!isUuid(i.id) || !name || name.length > TEXT_LIMIT || note.length > 1000 || !itemIds || !unowned?.length) return null;
  return { id: i.id, name, note, itemIds, unowned };
}
async function saveIdea(db: Db, i: Omit<Idea, 'createdAt'>) {
  await db.query(
    `insert into ideas (id, name, note, unowned) values ($1, $2, $3, $4)
     on conflict (id) do update set name = excluded.name, note = excluded.note, unowned = excluded.unowned`, [i.id, i.name, i.note, JSON.stringify(i.unowned)]);
  await db.query('delete from idea_items where idea_id = $1', [i.id]);
  await link(db, 'idea_items', 'idea_id', 'item_id', 'items', i.id, i.itemIds);
}
app.post('/ideas/save', async (c) => {
  const idea = readIdea(await readBody(c));
  if (!idea) return fail(c, 400, 'That could not be saved');
  await transaction((db) => saveIdea(db, idea));
  return c.json({ id: idea.id });
});
// They own one of the pieces now. When it was the last one, the idea becomes a normal outfit. Both happen together or not at all.
app.post('/ideas/fill', async (c) => {
  const { id, unownedId, itemId } = await readBody(c);
  if (![id, unownedId, itemId].every(isUuid)) return fail(c, 400, 'Nothing to change');
  const left = await transaction(async (db) => {
    const { rows: [idea] } = await db.query('select name, unowned from ideas where id = $1 for update', [id]);
    const unowned = (idea?.unowned ?? []) as Unowned[];
    const rest = unowned.filter((u) => u.id !== unownedId);
    if (rest.length === unowned.length || !(await db.query('select 1 from items where id = $1 and merged_into is null', [itemId])).rows.length) return null;
    await db.query(
      `insert into idea_items (idea_id, item_id, position) select $1, $2, coalesce(max(position), 0) + 1 from idea_items where idea_id = $1 on conflict do nothing`, [id, itemId]);
    if (rest.length) await db.query('update ideas set unowned = $2 where id = $1', [id, JSON.stringify(rest)]);
    else {
      await db.query('insert into outfits (id, name) values ($1, $2)', [id, idea.name]);
      await db.query('insert into outfit_items (outfit_id, item_id, position) select $1, item_id, position from idea_items where idea_id = $1', [id]);
      await db.query('delete from ideas where id = $1', [id]);
    }
    return rest.length;
  });
  return left === null ? fail(c, 404, 'That is no longer here') : c.json({ left });
});

app.post('/trips/pack', async (c) => {
  const { id, itemId, packed } = await readBody(c);
  if (!isUuid(id) || !isUuid(itemId) || typeof packed !== 'boolean') return fail(c, 400, 'Nothing to change');
  // Unpacking also covers anything that was grouped into this item after it was packed.
  if (packed) {
    await pool.query(
      `insert into trip_packed (trip_id, item_id) select t.id, i.id from trips t, items i where t.id = $1 and i.id = $2 on conflict do nothing`, [id, itemId]);
  } else {
    await pool.query(
      `with recursive same as (select $2::uuid as id union select i.id from items i join same s on i.merged_into = s.id)
       delete from trip_packed where trip_id = $1 and item_id in (select id from same)`, [id, itemId]);
  }
  return c.json({ ok: true });
});

// Runs after items are restored. Whatever is still here is left alone.
app.post('/restore/plans', async (c) => {
  const body = await readBody(c);
  const list = (v: unknown) => (Array.isArray(v) && v.length <= 5000 ? v : []);
  const outfits = list(body.outfits).map((raw) => ({ raw, plan: readOutfit(raw) }));
  const trips = list(body.trips).map((raw) => ({ raw, plan: readTrip(raw), packed: idList(raw?.packedIds, 1000) }));
  const wears = list(body.wears).map((raw) => ({ raw, plan: readWear(raw), itemIds: idList(raw?.itemIds, 100) }));
  const wishes = list(body.wishes).map((raw) => ({ raw, plan: readWish(raw) }));
  const dislikes = list(body.dislikes).map((raw) => ({ raw, plan: readDislike(raw) }));
  const ideas = list(body.ideas).map((raw) => ({ raw, plan: readIdea(raw) }));
  const date = (d: unknown) => typeof d === 'string' && !Number.isNaN(Date.parse(d));
  if (![...wears, ...wishes, ...dislikes, ...ideas].every((x) => x.plan && date(x.raw.createdAt)) || !wears.every((w) => w.itemIds)) return fail(c, 400, 'Something you wore, wished for, disliked, or saved as an idea is damaged in the backup');
  if (![...outfits, ...trips].every((x) => x.plan && date(x.raw.createdAt)) || !trips.every((t) => t.packed)) return fail(c, 400, 'An outfit or trip in the backup is damaged');
  const restored = await transaction(async (db) => {
    const count = { outfits: 0, trips: 0 };
    const isHere = async (table: 'outfits' | 'trips' | 'wears' | 'wishes' | 'dislikes' | 'ideas', id: string) => (await db.query(`select 1 from ${table} where id = $1`, [id])).rows.length > 0;
    for (const { raw, plan } of outfits) {
      if (await isHere('outfits', plan!.id)) continue;
      await saveOutfit(db, plan!);
      await db.query('update outfits set created_at = $2 where id = $1', [plan!.id, raw.createdAt]);
      count.outfits++;
    }
    for (const { raw, plan, packed } of trips) {
      if (await isHere('trips', plan!.id)) continue;
      await saveTrip(db, plan!);
      await db.query('update trips set created_at = $2 where id = $1', [plan!.id, raw.createdAt]);
      await db.query('insert into trip_packed (trip_id, item_id) select $1, id from items where id = any($2::uuid[]) on conflict do nothing', [plan!.id, packed]);
      count.trips++;
    }
    for (const { raw, plan, itemIds } of wears) {
      if (await isHere('wears', plan!.id)) continue;
      const added = await db.query(
        `insert into wears (id, outfit_id, name, worn_on, rating, created_at) values ($1, (select id from outfits where id = $2), $3, $4, $5, $6)
         on conflict do nothing returning id`, [plan!.id, plan!.outfitId, text(raw.name).slice(0, TEXT_LIMIT) || null, plan!.wornOn, plan!.rating, raw.createdAt]);
      if (added.rows.length) await link(db, 'wear_items', 'wear_id', 'item_id', 'items', plan!.id, itemIds!);
    }
    for (const { raw, plan } of wishes) {
      if (await isHere('wishes', plan!.id)) continue;
      await saveWish(db, plan!);
      await db.query('update wishes set created_at = $2 where id = $1', [plan!.id, raw.createdAt]);
    }
    for (const { raw, plan } of dislikes) {
      if (await isHere('dislikes', plan!.id) || !(await saveDislike(db, plan!))) continue;
      await db.query('update dislikes set created_at = $2 where id = $1', [plan!.id, raw.createdAt]);
    }
    for (const { raw, plan } of ideas) {
      // One that has become an outfit since the backup stays an outfit.
      if (await isHere('ideas', plan!.id) || await isHere('outfits', plan!.id)) continue;
      await saveIdea(db, plan!);
      await db.query('update ideas set created_at = $2 where id = $1', [plan!.id, raw.createdAt]);
    }
    return count;
  });
  return c.json(restored);
});

export default app;
