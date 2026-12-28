const API = import.meta.env.VITE_API_URL as string;
const BASE = import.meta.env.BASE_URL;
const TOKEN_KEY = `worn-token:${BASE}`;
const PHOTO_CACHE = `worn-photos:${BASE}`;

export type Photo = { id: string; thumbUrl: string };
export type Item = { id: string; type: string | null; mainPhotoId: string; photos: Photo[] };
export type Closet = { items: Item[]; storage: { used: number; limit: number } };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const isSignedIn = () => !!localStorage.getItem(TOKEN_KEY);

let onSignedOut = () => {};
export const whenSignedOut = (f: () => void) => { onSignedOut = f; };

async function clearPhone() {
  localStorage.removeItem(TOKEN_KEY);
  await caches.delete(PHOTO_CACHE).catch(() => {});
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

const thumbKey = (id: string) => `${BASE}photo-cache/${id}`;

export async function saveThumb(id: string, blob: Blob) {
  try {
    await (await caches.open(PHOTO_CACHE)).put(thumbKey(id), new Response(blob));
  } catch { /* A full cache only means a slower next visit. */ }
}

export async function deleteForever(what: { photoIds?: string[]; itemIds?: string[] }) {
  const { photoIds } = await api<{ photoIds: string[] }>('/delete', what);
  const cache = await caches.open(PHOTO_CACHE).catch(() => undefined);
  await Promise.all(photoIds.map((id) => cache?.delete(thumbKey(id)).catch(() => false)));
}

export async function loadThumb(photo: Photo): Promise<Blob> {
  const hit = await caches.open(PHOTO_CACHE).then((c) => c.match(thumbKey(photo.id))).catch(() => undefined);
  if (hit) return hit.blob();
  const res = await fetch(photo.thumbUrl);
  if (!res.ok) throw new Error('Photo link expired');
  const blob = await res.blob();
  await saveThumb(photo.id, blob);
  return blob;
}
