import { useEffect, useState } from 'react';
import { arrange, hasJacket, isLayer, openable } from '../../shared/figure';
import { loadThumb } from './api';
import type { Item, Shown } from './api';
import { likelyType } from './suggest';
import { Thumb, mainPhoto, openPhoto, useNear } from './ui';

// Where the garment is within its photo. The rest of a cutout is see-through, and the photo itself is never changed.
type Outline = { across: number; down: number; x: number; y: number; width: number; height: number; sides?: number[] };
const known = new Map<string, Promise<Outline>>();
const LOOK = 240;
const STEPS = 48;

async function measure(photo: Shown): Promise<Outline> {
  const { color, mask } = await loadThumb(photo);
  const url = URL.createObjectURL(mask ?? color);
  const canvas = document.createElement('canvas');
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [across, down] = [img.naturalWidth, img.naturalHeight];
    const whole = { across, down, x: 0, y: 0, width: across, height: down };
    if (!mask) return whole;
    const scale = Math.min(1, LOOK / Math.max(across, down));
    const [w, h] = [canvas.width, canvas.height] = [Math.max(1, Math.round(across * scale)), Math.max(1, Math.round(down * scale))];
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const [columns, rows] = [new Array<number>(w).fill(0), new Array<number>(h).fill(0)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 60) { columns[x]++; rows[y]++; }
    // A single stray dot left over from editing does not count.
    const ends = (list: number[]) => [list.findIndex((n) => n > 1), list.findLastIndex((n) => n > 1) + 1];
    const [[left, right], [top, bottom]] = [ends(columns), ends(rows)];
    if (left < 0 || top < 0) return whole;
    // How far the garment reaches from its middle, step by step. This is what lets one follow the outline of another.
    const reach = Array.from({ length: h }, (_, y) => {
      let [first, last] = [0, w - 1];
      while (first < w && data[(y * w + first) * 4 + 3] <= 60) first++;
      while (last >= 0 && data[(y * w + last) * 4 + 3] <= 60) last--;
      return first > last ? 0 : Math.max((left + right) / 2 - first, last + 1 - (left + right) / 2) / (right - left);
    });
    const sides = Array.from({ length: STEPS }, (_, i) => reach[Math.min(bottom - 1, Math.floor(top + (i + .5) / STEPS * (bottom - top)))]);
    return { across, down, sides, x: left / scale, y: top / scale, width: (right - left) / scale, height: (bottom - top) / scale };
  } finally {
    canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}
function outline(photo: Shown) {
  let found = known.get(photo.id);
  if (!found) {
    found = measure(photo);
    known.set(photo.id, found);
    found.catch(() => known.delete(photo.id));
  }
  return found;
}

// Which pieces of an outfit can be shown open or closed, outermost first.
const withOpen = (items: Item[]) => openable(items.map((i) => ({ id: i.id, type: likelyType(i), open: openPhoto(i) })));

// The clothes of an outfit in one picture, as if worn.
// shut lists the pieces to show closed. The rest are open if they can be.
export function Figure({ items, jacket = true, shut }: { items: Item[]; jacket?: boolean; shut?: ReadonlySet<string> }) {
  const [box, near] = useNear();
  const [outlines, setOutlines] = useState<Map<string, Outline>>(new Map());
  const canBeOpen = new Set(withOpen(items).map((p) => p.id));
  const photos = items.flatMap((i) => (canBeOpen.has(i.id) ? [mainPhoto(i), openPhoto(i)!] : [mainPhoto(i)]));
  const key = photos.map((p) => p.id).join();
  useEffect(() => {
    if (!near) return;
    let gone = false;
    // A photo that cannot be loaded keeps its place, and says so there.
    void Promise.all(photos.map(async (p) => [p.id, await outline(p).catch(() => ({ across: 3, down: 4, x: 0, y: 0, width: 3, height: 4 }))] as const))
      .then((all) => { if (!gone) setOutlines(new Map(all)); });
    return () => { gone = true; };
  }, [near, key]);
  const ready = photos.every((p) => outlines.has(p.id));
  const figure = ready ? arrange(items.map((i) => ({
    id: i.id, type: likelyType(i), shape: outlines.get(mainPhoto(i).id)!, open: canBeOpen.has(i.id) ? outlines.get(openPhoto(i)!.id) : undefined,
  })), jacket, shut) : null;
  return (
    <span className="figure" ref={box}>
      {figure?.spots.map((s) => {
        const item = items.find((i) => i.id === s.id)!;
        const photo = s.open ? openPhoto(item)! : mainPhoto(item);
        const o = outlines.get(photo.id)!;
        const scale = s.width / o.width;
        const [x, y] = [(n: number) => `${n / figure.width * 100}%`, (n: number) => `${n / figure.height * 100}%`];
        return <span key={s.id} data-piece={s.id} style={{ left: x(s.x - o.x * scale), top: y(s.y - o.y * scale), width: x(o.across * scale), height: y(o.down * scale) }}><Thumb key={photo.id} photo={photo} /></span>;
      })}
    </span>
  );
}

// A large picture of an outfit. If it has a jacket over something, a button in the corner takes it off or puts it back on.
// Pieces with an open photo have a button in the other corner. Each button says what a tap does.
export function WornPicture({ items }: { items: Item[] }) {
  const [on, setOn] = useState(true);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const pieces = withOpen(items).filter((p) => on || !isLayer(p.type));
  // Nothing under a closed piece can be seen, so it gets no button until that one is opened.
  const closed = pieces.findIndex((p) => shut.has(p.id));
  const buttons = closed < 0 ? pieces : pieces.slice(0, closed + 1);
  const flip = (id: string) => setShut((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return (
    <div className="framed">
      <span className="stage" role="img" aria-label="Outfit"><Figure items={items} jacket={on} shut={shut} /></span>
      {buttons.length > 0 && <div className="opens">{buttons.map((p) => <button key={p.id} onClick={() => flip(p.id)}>{shut.has(p.id) ? 'Open' : 'Close'} {p.type!.toLowerCase()}</button>)}</div>}
      {hasJacket(items.map(likelyType)) && <button className="jacket" onClick={() => setOn(!on)}>{on ? 'Jacket off' : 'Jacket on'}</button>}
    </div>
  );
}
