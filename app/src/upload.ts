import { api, saveThumb } from './api';

const AT_ONCE = 3;
const FULL_SIDE = 2048;
const THUMB_SIDE = 480;

export type Upload = { id: string; file: File; status: 'waiting' | 'working' | 'done' | 'failed'; error?: string };

export function fit(width: number, height: number, side: number) {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function toJpeg(img: HTMLImageElement, side: number, quality: number) {
  const size = fit(img.naturalWidth, img.naturalHeight, side);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This photo could not be prepared');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  canvas.width = canvas.height = 0; // iPhones only free canvas memory when it is emptied
  if (!blob) throw new Error('This photo could not be prepared');
  return { blob, ...size };
}

async function prepare(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This file could not be opened as a photo'); });
    return { full: await toJpeg(img, FULL_SIDE, 0.85), thumb: await toJpeg(img, THUMB_SIDE, 0.75) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Large photos are resized one at a time so the phone does not run out of memory.
let queue: Promise<unknown> = Promise.resolve();
function prepareInTurn(file: File) {
  const next = queue.then(() => prepare(file));
  queue = next.catch(() => {});
  return next;
}

async function put(url: string, blob: Blob) {
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: blob })
    .catch(() => { throw new Error('Connection lost during upload'); });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

async function uploadOne(u: Upload) {
  const { full, thumb } = await prepareInTurn(u.file);
  const start = await api<{ done: boolean; fullUrl: string; thumbUrl: string }>(
    '/uploads', { id: u.id, width: full.width, height: full.height });
  if (!start.done) {
    await Promise.all([put(start.fullUrl, full.blob), put(start.thumbUrl, thumb.blob)]);
    await api(`/uploads/${u.id}/complete`, {});
  }
  await saveThumb(u.id, thumb.blob);
}

export async function runUploads(list: Upload[], update: (id: string, change: Partial<Upload>) => void) {
  const todo = [...list];
  const worker = async () => {
    for (let u = todo.shift(); u; u = todo.shift()) {
      update(u.id, { status: 'working', error: undefined });
      try {
        await uploadOne(u);
        update(u.id, { status: 'done' });
      } catch (e) {
        update(u.id, { status: 'failed', error: e instanceof Error ? e.message : 'Upload failed' });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
