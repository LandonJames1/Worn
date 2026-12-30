import type { Details, Suggestion } from '../../shared/lists';
import type { Plans, Wear } from '../../shared/plans';
import type { Place } from '../../shared/weather';
import { NO_STYLE } from '../../shared/style';
import type { Style } from '../../shared/style';
import type { Part } from './cutout';

const API = import.meta.env.VITE_API_URL as string;
const BASE = import.meta.env.BASE_URL;
const TOKEN_KEY = `worn-token:${BASE}`;
const PHOTO_CACHE = `worn-photos-2:${BASE}`;

export type Version = { id: string; kind: 'garment' | 'label' | 'open'; width: number | null; height: number | null; thumbUrl: string; thumbMaskUrl: string | null };
// Anything that can be shown as a photo.
export type Shown = Omit<Version, 'kind'>;
// A photo of an outfit the owner likes. It is not part of the closet.
export type Look = Shown & { note: string | null; groups: string[] };
export type Photo = Version & { earlier: Version[] };
export type Item = Details & { id: string; archived: boolean; mainPhotoId: string; photos: Photo[]; suggestion?: Suggestion | null; guess?: Pick<Suggestion, 'brand' | 'material'> | null; toAsk?: string[]; news?: boolean; worn?: { times: number; last: string } | null };
// photo is of the owner in what they wore, without their face or the background.
export type Worn = Wear & { photo?: Shown | null };
export type Closet = { items: Item[]; storage: { used: number; limit: number }; ai?: { ready: boolean; spent: number; limit: number }; style: Style; looks: Look[]; wears: Worn[] } & Omit<Plans, 'wears'>;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const isSignedIn = () => !!localStorage.getItem(TOKEN_KEY);

let onSignedOut = () => {};
export const whenSignedOut = (f: () => void) => { onSignedOut = f; };

async function clearPhotos(keep?: string) {
  for (const k of await caches.keys().catch(() => [])) {
    if (k !== keep && k.endsWith(`:${BASE}`) && k.startsWith('worn-photos')) await caches.delete(k);
  }
}
// Photos saved by older versions of the app are no longer used.
if ('caches' in window) void clearPhotos(PHOTO_CACHE);

// The city for the weather. It is only kept on this phone, and goes away when signing out.
const PLACE_KEY = `worn-city:${BASE}`;
export function savedPlace(): Place | null {
  try { return JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null'); } catch { return null; }
}
export const savePlace = (place: Place | null) => (place ? localStorage.setItem(PLACE_KEY, JSON.stringify(place)) : localStorage.removeItem(PLACE_KEY));

async function clearPhone() {
  savePlace(null);
  localStorage.removeItem(TOKEN_KEY);
  await clearPhotos();
  onSignedOut();
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  let res: Response;
  try {
    res = await fetch(API + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) await clearPhone();
    throw new ApiError(res.status, data.error ?? 'Something went wrong. Please try again.');
  }
  return data as T;
}

export async function signIn(email: string, password: string) {
  const { token } = await api<{ token: string }>('/sign-in', { email, password });
  localStorage.setItem(TOKEN_KEY, token);
  // Ask the phone not to clear our saved data when space is low.
  navigator.storage?.persist?.().catch(() => {});
}

export async function signOut() {
  await api('/sign-out', {});
  await clearPhone();
}

const thumbKey = (id: string, part: 'color' | 'mask') => `${BASE}photo-cache/${id}/${part}`;

export async function saveThumb(id: string, { color, mask }: Part) {
  if (!isSignedIn()) return;
  try {
    const cache = await caches.open(PHOTO_CACHE);
    // The shape goes first, so a half-saved photo is never mistaken for a complete one.
    if (mask) await cache.put(thumbKey(id, 'mask'), new Response(mask));
    await cache.put(thumbKey(id, 'color'), new Response(color));
    // If you signed out while this photo was loading, do not leave it on the phone.
    if (!isSignedIn()) await clearPhotos();
  } catch { /* A full cache only means a slower next visit. */ }
}

// The closet itself is kept too, so it can be viewed without a connection.
const CLOSET_KEY = `${BASE}photo-cache/closet`;
export async function savedCloset(): Promise<Closet | null> {
  try {
    const hit = await (await caches.open(PHOTO_CACHE)).match(CLOSET_KEY);
    // A closet saved by an older version of the app does not have all of these.
    return hit ? { outfits: [], trips: [], wears: [], wishes: [], dislikes: [], ideas: [], style: NO_STYLE, looks: [], ...(await hit.json()) } : null;
  } catch { return null; }
}

let keeping = 0;
export async function keepForOffline(closet: Closet) {
  const mine = ++keeping;
  const going = () => mine === keeping && isSignedIn() && navigator.onLine;
  if (!going()) return;
  try {
    const cache = await caches.open(PHOTO_CACHE);
    await cache.put(CLOSET_KEY, new Response(JSON.stringify(closet)));
    if (!isSignedIn()) return void (await clearPhotos());
    const saved = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const photos: Shown[] = [...closet.items.flatMap((i) => i.photos), ...closet.looks, ...(closet.wears ?? []).flatMap((w) => w.photo ?? [])];
    const known = new Set([...photos.map((p) => p.id), ...closet.items.flatMap((i) => i.photos.flatMap((p) => p.earlier.map((e) => e.id)))]);
    // Remove photos that were deleted from another device.
    for (const path of saved) {
      const id = path.match(/photo-cache\/([\w-]+)\/(color|mask)$/)?.[1];
      if (id && !known.has(id) && going()) await cache.delete(path);
    }
    // Then fetch, a few at a time, whatever has not been seen on this phone yet.
    const todo = photos.filter((p) => !saved.has(thumbKey(p.id, 'color')));
    await Promise.all([1, 2, 3].map(async () => {
      for (let p = todo.shift(); p && going(); p = todo.shift()) await loadThumb(p);
    }));
  } catch { /* Whatever is missing is tried again next time. */ }
}

export async function deleteForever(what: { photoIds?: string[]; itemIds?: string[] }) {
  const { photoIds } = await api<{ photoIds: string[] }>('/delete', what);
  const cache = await caches.open(PHOTO_CACHE).catch(() => undefined);
  await Promise.all(photoIds.map((id) => Promise.all([cache?.delete(thumbKey(id, 'color')), cache?.delete(thumbKey(id, 'mask'))]).catch(() => [])));
}

export async function download(url: string | null) {
  if (!url) return null;
  const res = await fetch(url);
  if (!res.ok) throw new Error('This photo could not be loaded');
  return res.blob();
}
async function downloadPart(url: string, maskUrl: string | null): Promise<Part> {
  const [color, mask] = await Promise.all([download(url), download(maskUrl)]);
  return { color: color!, mask };
}
type Links = { url: string; maskUrl: string | null; thumbUrl: string; thumbMaskUrl: string | null };

export async function loadThumb(photo: Shown): Promise<Part> {
  try {
    const cache = await caches.open(PHOTO_CACHE);
    const [color, mask] = await Promise.all([cache.match(thumbKey(photo.id, 'color')), cache.match(thumbKey(photo.id, 'mask'))]);
    if (color && (mask || !photo.thumbMaskUrl)) return { color: await color.blob(), mask: mask ? await mask.blob() : null };
  } catch { /* Fall through to the network. */ }
  const part = await downloadPart(photo.thumbUrl, photo.thumbMaskUrl).catch(async () => {
    // Links last 15 minutes. Ask for a new one if this one has run out.
    const fresh = await api<Links>(`/photos/${photo.id}/url`);
    return downloadPart(fresh.thumbUrl, fresh.thumbMaskUrl);
  });
  await saveThumb(photo.id, part);
  return part;
}

// Without a connection, the small copy on the phone is better than nothing.
export async function loadFull(photo: Shown): Promise<Part> {
  try {
    const links = await api<Links>(`/photos/${photo.id}/url`);
    return await downloadPart(links.url, links.maskUrl);
  } catch {
    return loadThumb(photo);
  }
}
