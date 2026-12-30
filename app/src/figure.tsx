import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { arrange, hasJacket, isLayer, openable } from '../../shared/figure';
import { loadThumb } from './api';
import type { Item, Shown } from './api';
import type { Unowned } from '../../shared/plans';
import { drawn } from './drawn';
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
  try { return await trace(url, !!mask); } finally { URL.revokeObjectURL(url); }
}
async function trace(url: string, mask: boolean): Promise<Outline> {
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
  } finally { canvas.width = canvas.height = 0; }
}
// Something to show in the picture: a photo, or a drawing of a piece they do not own.
type Look = { key: string; measure: () => Promise<Outline>; show: ReactNode };
function outline({ key, measure }: Look) {
  let found = known.get(key);
  if (!found) {
    found = measure();
    known.set(key, found);
    found.catch(() => known.delete(key));
  }
  return found;
}
const ofPhoto = (photo: Shown): Look => ({ key: photo.id, measure: () => measure(photo), show: <Thumb key={photo.id} photo={photo} /> });
export const Drawn = ({ piece }: { piece: Unowned }) => <span className="picture"><img src={drawn(piece).url} alt="" draggable={false} /></span>;
const ofDrawing = (piece: Unowned): Look => { const { url } = drawn(piece); return { key: url, measure: () => trace(url, true), show: <Drawn key={url} piece={piece} /> }; };
type Part = { id: string; type: string | null; main: Look; open?: Look };

// Which pieces of an outfit can be shown open or closed, outermost first.
const partsOf = (items: Item[], unowned: Unowned[]): Part[] => [
  ...items.map((i) => { const open = openPhoto(i); return { id: i.id, type: likelyType(i), main: ofPhoto(mainPhoto(i)), open: open && ofPhoto(open) }; }),
  ...unowned.map((u) => ({ id: u.id, type: u.type, main: ofDrawing(u) })),
];

// The clothes of an outfit in one picture, as if worn.
// shut lists the pieces to show closed. The rest are open if they can be.
export function Figure({ items, unowned = [], jacket = true, shut }: { items: Item[]; unowned?: Unowned[]; jacket?: boolean; shut?: ReadonlySet<string> }) {
  const [box, near] = useNear();
  const [outlines, setOutlines] = useState<Map<string, Outline>>(new Map());
  const parts = partsOf(items, unowned);
  const canBeOpen = new Set(openable(parts).map((p) => p.id));
  const looks = parts.flatMap((p) => (canBeOpen.has(p.id) ? [p.main, p.open!] : [p.main]));
  const key = looks.map((l) => l.key).join();
  useEffect(() => {
    if (!near) return;
    let gone = false;
    // A photo that cannot be loaded keeps its place, and says so there.
    void Promise.all(looks.map(async (l) => [l.key, await outline(l).catch(() => ({ across: 3, down: 4, x: 0, y: 0, width: 3, height: 4 }))] as const))
      .then((all) => { if (!gone) setOutlines(new Map(all)); });
    return () => { gone = true; };
  }, [near, key]);
  const ready = looks.every((l) => outlines.has(l.key));
  const figure = ready ? arrange(parts.map((p) => ({
    id: p.id, type: p.type, shape: outlines.get(p.main.key)!, open: canBeOpen.has(p.id) ? outlines.get(p.open!.key) : undefined,
  })), jacket, shut) : null;
  return (
    <span className="figure" ref={box}>
      {figure?.spots.map((s) => {
        const part = parts.find((p) => p.id === s.id)!;
        const look = s.open ? part.open! : part.main;
        const o = outlines.get(look.key)!;
        const scale = s.width / o.width;
        const [x, y] = [(n: number) => `${n / figure.width * 100}%`, (n: number) => `${n / figure.height * 100}%`];
        return <span key={s.id} data-piece={s.id} style={{ left: x(s.x - o.x * scale), top: y(s.y - o.y * scale), width: x(o.across * scale), height: y(o.down * scale) }}>{look.show}</span>;
      })}
    </span>
  );
}

// A large picture of an outfit. If it has a jacket over something, a button in the corner takes it off or puts it back on.
// Pieces with an open photo have a button in the other corner. Each button says what a tap does.
export function WornPicture({ items, unowned = [] }: { items: Item[]; unowned?: Unowned[] }) {
  const [on, setOn] = useState(true);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const parts = partsOf(items, unowned);
  const pieces = openable(parts).filter((p) => on || !isLayer(p.type));
  // Nothing under a closed piece can be seen, so it gets no button until that one is opened.
  const closed = pieces.findIndex((p) => shut.has(p.id));
  const buttons = closed < 0 ? pieces : pieces.slice(0, closed + 1);
  const flip = (id: string) => setShut((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return (
    <div className="framed">
      <span className="stage" role="img" aria-label="Outfit"><Figure items={items} unowned={unowned} jacket={on} shut={shut} /></span>
      {buttons.length > 0 && <div className="opens">{buttons.map((p) => <button key={p.id} onClick={() => flip(p.id)}>{shut.has(p.id) ? 'Open' : 'Close'} {p.type!.toLowerCase()}</button>)}</div>}
      {hasJacket(parts.map((p) => p.type)) && <button className="jacket" onClick={() => setOn(!on)}>{on ? 'Jacket off' : 'Jacket on'}</button>}
    </div>
  );
}
