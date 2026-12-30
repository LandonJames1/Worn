// Shrinks photos using only what is built into Safari.
// A photo with a transparent background becomes two files: its colors (JPEG) and its shape (PNG).
const KEEP_SIZE = 2560; // Photos up to this many pixels on the long side keep their exact dimensions.
const LARGE_SIDE = 2048; // Bigger ones, such as straight from the camera, are reduced to this.
const THUMB_SIDE = 720;

export type Part = { color: Blob; mask: Blob | null };
export type Prepared = { width: number; height: number; full: Part; thumb: Part };

export function fit(width: number, height: number, side: number) {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function board(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This photo could not be prepared');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}
// iPhones only free canvas memory when the canvas is emptied.
const release = (canvas: HTMLCanvasElement) => { canvas.width = canvas.height = 0; };

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    (b) => (b && b.type === type ? resolve(b) : reject(new Error('This photo could not be prepared'))), type, quality));
}

function hasTransparency(data: Uint8ClampedArray) {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) clear++;
  return clear > data.length / 4 / 1000;
}

async function encode(img: HTMLImageElement, width: number, height: number, cutout: boolean | null, quality: number) {
  const { canvas, ctx } = board(width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const original = ctx.getImageData(0, 0, width, height);
  const px = original.data;
  if (!(cutout ?? hasTransparency(px))) {
    const color = await toBlob(canvas, 'image/jpeg', quality);
    release(canvas);
    return { color, mask: null };
  }

  // Extend the clothing's colors outward behind the shape, so no halo shows along the edges.
  const out = board(width, height);
  out.ctx.fillStyle = '#888';
  out.ctx.fillRect(0, 0, width, height);
  const steps: number[] = [];
  for (let s = 2; Math.min(width, height) / s >= 1; s *= 2) steps.unshift(s);
  for (const s of steps) {
    const small = board(Math.max(1, Math.floor(width / s)), Math.max(1, Math.floor(height / s)));
    const { width: w, height: h } = small.canvas;
    small.ctx.drawImage(canvas, 0, 0, w, h);
    const d = small.ctx.getImageData(0, 0, w, h);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 8 ? 255 : 0;
    small.ctx.putImageData(d, 0, 0);
    out.ctx.drawImage(small.canvas, 0, 0, width, height);
    release(small.canvas);
  }
  const base = out.ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] > 32) {
      base.data[i] = px[i];
      base.data[i + 1] = px[i + 1];
      base.data[i + 2] = px[i + 2];
    }
  }
  out.ctx.putImageData(base, 0, 0);
  const color = await toBlob(out.canvas, 'image/jpeg', quality);
  release(out.canvas);

  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 0;
  ctx.putImageData(original, 0, 0);
  const mask = await toBlob(canvas, 'image/png');
  release(canvas);
  return { color, mask };
}

// A small JPEG of a photo to show Claude, such as of a jacket in a store. It is not saved anywhere.
export async function forClaude(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This file could not be opened as a photo'); });
    const { width, height } = fit(img.naturalWidth, img.naturalHeight, 1120);
    const { canvas, ctx } = board(width, height);
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
    release(canvas);
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepare(file: Blob): Promise<Prepared> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This file could not be opened as a photo'); });
    const { naturalWidth: w, naturalHeight: h } = img;
    const size = Math.max(w, h) > KEEP_SIZE ? fit(w, h, LARGE_SIDE) : { width: w, height: h };
    const small = fit(w, h, THUMB_SIDE);
    const full = await encode(img, size.width, size.height, null, 0.9);
    const thumb = await encode(img, small.width, small.height, !!full.mask, 0.85);
    return { ...size, full, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}
