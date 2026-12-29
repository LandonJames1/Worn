import { groupOfType } from './lists';

// Lays out an outfit the way it is worn. Everything is in inches, with the collar at 0 and the middle of the body at 0.
export type Shape = { width: number; height: number }; // Of the garment itself, without the empty space around it. Only the proportions matter.
export type Piece = { id: string; type: string | null; shape: Shape };
export type Spot = { id: string; x: number; y: number; width: number; height: number };
export type Figure = { width: number; height: number; spots: Spot[] };

// How long each type is, and the widest it can be, so that something folded or lying on its side does not become huge.
const SIZES: Record<string, [length: number, widest: number]> = {
  'T-shirt': [28, 38], Shirt: [30, 38], Sweater: [27, 40], Hoodie: [30, 40], Jacket: [28, 42], Blazer: [31, 42], Coat: [39, 44],
  Jeans: [41, 26], Pants: [41, 26], Shorts: [20, 26], Shoes: [13, 13], Hat: [8, 11], Belt: [11, 11], Bag: [15, 14], Accessory: [9, 9],
};
const TOPS = ['T-shirt', 'Shirt', 'Sweater', 'Hoodie'];
const LAYERS = ['Jacket', 'Blazer', 'Coat'];
const WAIST = 23;
const SIDE = 14;
const EDGE = 2.5;

export const isLayer = (type: string | null) => groupOfType(type) === 'Layers';
// Taking the jacket off only makes sense when there is something under it.
export const hasJacket = (types: (string | null)[]) => types.some(isLayer) && types.some((t) => groupOfType(t) === 'Tops');

// The first spot is at the back. Taking the jacket off leaves everything else where it was. Only a top with wide sleeves is
// drawn a little smaller while it is under a jacket, never so much that it no longer reaches the pants.
export function arrange(pieces: Piece[], jacket = true): Figure {
  const size = ({ type, shape }: Piece, wide = 0): Shape => {
    const [length, widest] = SIZES[type ?? ''] ?? [SIDE, SIDE];
    const scale = Math.min(length / shape.height, widest / shape.width);
    const bigger = Math.min(1.25, Math.max(1, wide / (shape.width * scale)));
    return { width: shape.width * scale * bigger, height: shape.height * scale * bigger };
  };
  // One of each kind is worn. A second pair of shoes, for example, goes beside the outfit, so nothing is ever hidden behind its twin.
  const worn = new Map<string, Piece>();
  const beside: Piece[] = [];
  for (const p of pieces) {
    const group = groupOfType(p.type);
    const place = group === 'Tops' || group === 'Layers' ? p.type! : group === 'Bottoms' || group === 'Shoes' ? group : p.type === 'Hat' ? 'Hat' : null;
    if (place && !worn.has(place)) worn.set(place, p);
    else beside.push(p);
  }
  const spots: (Spot & { layer?: boolean })[] = [];
  const put = (p: Piece, y: number, s: Shape, layer = false) => spots.push({ id: p.id, x: -s.width / 2, y, ...s, layer });

  const upper: [Piece, Shape][] = [];
  for (const type of [...TOPS, ...LAYERS]) {
    const p = worn.get(type);
    // A jacket is always a little wider than what is under it, so sleeves do not stick out.
    if (p) upper.push([p, size(p, isLayer(type) ? Math.max(0, ...upper.map(([, s]) => s.width)) * 1.1 : 0)]);
  }
  const tops = upper.filter(([p]) => !isLayer(p.type));
  const hem = Math.min(...(tops.length ? tops : upper).map(([, s]) => s.height));
  const waist = upper.length ? Math.min(WAIST, hem - 3) : 0;
  const [bottoms, shoes, hat] = [worn.get('Bottoms'), worn.get('Shoes'), worn.get('Hat')];
  const legs = bottoms && size(bottoms);
  // Pants fall over the shoes. Under shorts there is a gap, where the leg would be.
  const long = !!bottoms && bottoms.type !== 'Shorts';
  const floor = legs ? waist + legs.height + (long ? -3 : 3) : upper.length ? Math.max(...upper.map(([, s]) => s.height)) + 3 : 0;
  if (shoes) put(shoes, floor, size(shoes));
  if (bottoms) put(bottoms, waist, legs!);
  for (const [p, s] of upper) put(p, isLayer(p.type) && tops.length ? .6 : 0, s, isLayer(p.type));
  if (hat) { const s = size(hat); put(hat, -s.height - 1.5, s); }

  // Everything else goes in columns beside the legs, right side first.
  let [top, bottom] = spots.length ? [Math.min(...spots.map((s) => s.y)), Math.max(...spots.map((s) => s.y + s.height))] : [0, 0];
  if (!spots.length) {
    const across = Math.ceil(Math.sqrt(beside.length));
    beside.forEach((p, i) => {
      const s = size(p);
      spots.push({ id: p.id, x: (i % across) * (SIDE + 2) + (SIDE - s.width) / 2, y: Math.floor(i / across) * (SIDE + 2) + (SIDE - s.height) / 2, ...s });
    });
  } else {
    const start = legs && upper.length ? waist + 5 : top;
    const slot = Math.min(SIDE + 2, Math.max(8, (bottom - start) / Math.ceil(beside.length / 2)));
    const body = [...spots];
    beside.forEach((p, i) => {
      const full = size(p);
      const shrink = Math.min(1, (slot - 1) / full.height);
      const s = { width: full.width * shrink, height: full.height * shrink };
      const y = start + Math.floor(i / 2) * slot + (slot - s.height) / 2;
      const near = Math.max(0, ...body.filter((b) => b.y < y + s.height && b.y + b.height > y).map((b) => b.width / 2));
      spots.push({ id: p.id, x: i % 2 ? -near - 1.5 - s.width : near + 1.5, y, ...s });
    });
  }

  // The frame is 3 by 4, like every photo in the app, and always holds every piece whole.
  top = Math.min(0, ...spots.map((s) => s.y));
  bottom = Math.max(1, ...spots.map((s) => s.y + s.height));
  const [left, right] = [Math.min(...spots.map((s) => s.x)), Math.max(...spots.map((s) => s.x + s.width))];
  const middle = worn.size ? 0 : (left + right) / 2;
  const half = Math.max(1, right - middle, middle - left);
  const height = Math.max(bottom - top + EDGE * 2, (half * 2 + EDGE * 2) * 4 / 3);
  const width = height * 3 / 4;
  const dy = (height - (bottom - top)) / 2 - top;
  const cover = jacket && tops.length ? Math.max(0, ...upper.filter(([p]) => isLayer(p.type)).map(([, s]) => s.width)) : 0;
  const under = new Set(cover ? tops.map(([p]) => p.id) : []);
  return {
    width, height,
    spots: spots.filter((s) => jacket || !s.layer).map(({ layer, ...s }) => {
      const smaller = under.has(s.id) ? Math.min(1, Math.max(.82, cover * .97 / s.width)) : 1;
      return { id: s.id, x: s.x + s.width * (1 - smaller) / 2 - middle + width / 2, y: s.y + dy, width: s.width * smaller, height: s.height * smaller };
    }),
  };
}
