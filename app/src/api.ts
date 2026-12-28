import type { Details } from '../../shared/lists';
import type { Part } from './cutout';

const API = import.meta.env.VITE_API_URL as string;
const BASE = import.meta.env.BASE_URL;
const TOKEN_KEY = `worn-token:${BASE}`;
const PHOTO_CACHE = `worn-photos-2:${BASE}`;

export type Photo = { id: string; width: number | null; height: number | null; thumbUrl: string; thumbMaskUrl: string | null };
export type Item = Details & { id: string; mainPhotoId: string; photos: Photo[] };
export type Closet = { items: Item[]; storage: { used: number; limit: number } };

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

async function clearPhone() {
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

export async function deleteForever(what: { photoIds?: string[]; itemIds?: string[] }) {
  const { photoIds } = await api<{ photoIds: string[] }>('/delete', what);
  const cache = await caches.open(PHOTO_CACHE).catch(() => undefined);
  await Promise.all(photoIds.map((id) => Promise.all([cache?.delete(thumbKey(id, 'color')), cache?.delete(thumbKey(id, 'mask'))]).catch(() => [])));
}

async function download(url: string | null) {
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

export async function loadThumb(photo: Photo): Promise<Part> {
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

export async function loadFull(id: string): Promise<Part> {
  const links = await api<Links>(`/photos/${id}/url`);
  return downloadPart(links.url, links.maskUrl);
}
