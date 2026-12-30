import { api, saveThumb } from './api';
import { prepare } from './cutout';

const AT_ONCE = 3;
// Where a photo goes: into an existing item, in place of another photo, into the outfits the owner likes, with a day an outfit was worn, or, by default, into a new item.
export type Target = { itemId: string; kind: 'garment' | 'label' } | { replaces: string } | { look: { groups: string[] } } | { wear: string };
export type Upload = { key: string; file: File; to?: Target; status: 'waiting' | 'working' | 'done' | 'already' | 'failed'; error?: string };

// The same file always gets the same id, so adding a photo again does not make a copy.
// An outfit the owner likes gets a different id than the same photo would get in the closet, so it can be in both.
async function photoId(file: Blob, to?: Target) {
  const salt = !to ? '' : 'look' in to ? 'look' : 'wear' in to ? `wear ${to.wear}` : '';
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob(salt ? [salt, file] : [file]).arrayBuffer())).slice(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// Large photos are prepared one at a time so the phone does not run out of memory.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>) {
  const next = queue.then(work);
  queue = next.catch(() => {});
  return next;
}

export async function put(url: string | null, blob: Blob | null) {
  if (!url || !blob) return;
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': blob.type }, body: blob })
    .catch(() => { throw new Error('Connection lost during upload'); });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

type Links = { done: boolean; fullUrl: string; thumbUrl: string; maskUrl: string | null; thumbMaskUrl: string | null };

export async function uploadPhoto(file: Blob, to?: Target): Promise<'done' | 'already'> {
  const { id, photo } = await inTurn(async () => ({ id: await photoId(file, to), photo: await prepare(file) }));
  const links = await api<Links>('/uploads', { id, width: photo.width, height: photo.height, cutout: !!photo.full.mask });
  if (links.done) return 'already';
  await Promise.all([
    put(links.fullUrl, photo.full.color), put(links.maskUrl, photo.full.mask),
    put(links.thumbUrl, photo.thumb.color), put(links.thumbMaskUrl, photo.thumb.mask),
  ]);
  await api(`/uploads/${id}/complete`, to ?? {});
  await saveThumb(id, photo.thumb);
  return 'done';
}

export async function runUploads(list: Upload[], update: (key: string, change: Partial<Upload>) => void) {
  const todo = [...list];
  const worker = async () => {
    for (let u = todo.shift(); u; u = todo.shift()) {
      update(u.key, { status: 'working', error: undefined });
      try {
        update(u.key, { status: await uploadPhoto(u.file, u.to) });
      } catch (e) {
        update(u.key, { status: 'failed', error: e instanceof Error ? e.message : 'Upload failed' });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
