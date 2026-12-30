import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { fit } from './cutout';
import { Sheet, message } from './ui';
import { uploadPhoto } from './upload';

// A photo of the owner in an outfit. Their face and the background never leave the phone: the background is taken out by the
// iPhone before the photo gets here, and everything above a line they place is deleted before anything is uploaded.
const BACKGROUND = 'This photo still has its background. In Photos, hold your finger on yourself, tap Copy, then come back and tap Paste.';
const CLEAR = 0.05; // How much of a photo has to be see-through for its background to count as gone.
const MOST = 2048;
type Opened = { img: HTMLImageElement; url: string };

const pngOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This photo could not be prepared'))), 'image/png'));

// Opens a cutout and guesses where the shoulders start. Refuses a photo that still has its background.
async function openCutout(file: Blob): Promise<Opened & { cut: number }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  const canvas = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode().catch(() => { throw new Error('This file could not be opened as a photo'); });
    const { width, height } = fit(img.naturalWidth, img.naturalHeight, 240);
    [canvas.width, canvas.height] = [width, height];
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    let clear = 0;
    let [top, bottom] = [height, 0];
    for (let i = 3; i < data.length; i += 4) {
      const y = Math.floor(i / 4 / width);
      if (data[i] < 20) clear++;
      else { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
    if (clear < width * height * CLEAR) throw new Error(BACKGROUND);
    return { img, url, cut: (top + (bottom - top) * 0.16) / height };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  } finally { canvas.width = canvas.height = 0; }
}

// Makes a new picture of only what is below the line. The part above it is not in the result in any form.
async function below(img: HTMLImageElement, cut: number): Promise<Blob> {
  const from = Math.ceil(img.naturalHeight * cut);
  const [w, h] = [img.naturalWidth, img.naturalHeight - from];
  const { width, height } = fit(w, h, MOST);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  try {
    canvas.getContext('2d')!.drawImage(img, 0, from, w, h, 0, 0, width, height);
    return await pngOf(canvas);
  } finally { canvas.width = canvas.height = 0; }
}

export function FitPhotoSheet({ wearId, close, saved }: { wearId: string; close: () => void; saved: () => Promise<void> }) {
  const [photo, setPhoto] = useState<Opened | null>(null);
  const [cut, setCut] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const take = async (file: Blob) => {
    const { cut: guess, ...opened } = await openCutout(file);
    setPhoto(opened);
    setCut(guess);
  };
  const paste = () => {
    // Safari only allows this if it is asked for right away in the tap.
    const reading = navigator.clipboard?.read ? navigator.clipboard.read() : Promise.reject(new Error());
    void act(async () => {
      const items = await reading.catch(() => { throw new Error('Nothing was pasted'); });
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return take(await item.getType(type));
      }
      throw new Error('There is no photo to paste');
    });
  };
  const place = (y: number) => setCut(Math.min(0.9, Math.max(0, y)));
  const drag = (e: PointerEvent) => {
    if (busy || (e.type === 'pointermove' && !e.buttons)) return;
    const box = frame.current!.getBoundingClientRect();
    if (e.type === 'pointerdown') frame.current!.setPointerCapture(e.pointerId);
    place((e.clientY - box.top) / box.height);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowUp: -0.01, ArrowDown: 0.01 }[e.key];
    if (step) { e.preventDefault(); place(cut + step); }
  };
  return (
    <Sheet heading={photo ? 'Remove your face' : 'Photo of you'} close={() => { if (!busy) close(); }} foot={photo && (
      <div className="pair">
        <button disabled={busy} onClick={() => { setPhoto(null); setError(''); }}>Back</button>
        <button className="main" disabled={busy} onClick={() => void act(async () => {
          await uploadPhoto(await below(photo.img, cut), { wear: wearId });
          await saved();
        })}>{busy ? 'Saving…' : 'Delete above the line'}</button>
      </div>
    )}>
      {error && <p role="alert">{error}</p>}
      {photo ? (
        <div className="cutter" ref={frame} onPointerDown={drag} onPointerMove={drag}>
          <img src={photo.url} alt="You" draggable={false} />
          <span className="cover" style={{ height: `${cut * 100}%` }}>
            <span className="grip" role="slider" tabIndex={0} aria-label="Line" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={90} aria-valuenow={Math.round(cut * 100)} onKeyDown={key} />
          </span>
        </div>
      ) : (
        <div className="options">
          <button disabled={busy} onClick={paste}>Paste</button>
          <button disabled={busy} onClick={() => input.current!.click()}>Choose photo</button>
          <input ref={input} type="file" accept="image/*" aria-label="Photo of you" hidden onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void act(() => take(file));
          }} />
        </div>
      )}
    </Sheet>
  );
}
