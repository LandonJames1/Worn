import { groupOfType } from './lists';

// Lays out an outfit the way it is worn. Everything is in inches, with the collar at 0 and the middle of the body at 0.
export type Shape = { width: number; height: number; sides?: number[] };
// width and height are of the garment itself, without the empty space around it. Only the proportions matter.
// sides is how far it reaches from its middle at even steps from top to bottom, as a part of its width, so at most about 0.5.
// open is its shape in the photo that shows it worn open, if there is one.
export type Piece = { id: string; type: string | null; shape: Shape; open?: Shape };
// open means the spot is for the open photo.
export type Spot = { id: string; x: number; y: number; width: number; height: number; open?: boolean };
export type Figure = { width: number; height: number; spots: Spot[] };

// How long each type is, and the widest it can be, so that something folded or lying on its side does not become huge.
const SIZES: Record<string, [length: number, widest: number]> = {
  'T-shirt': [28, 38], Shirt: [30, 38], Sweater: [27, 40], Hoodie: [30, 40], Jacket: [28, 42], Blazer: [31, 42], Coat: [39, 44],
  Jeans: [41, 26], Pants: [41, 26], Shorts: [20, 26], Shoes: [13, 13], Hat: [8, 11], Tie: [16, 9], Belt: [11, 11], Bag: [15, 14], Accessory: [9, 9],
};
const TOPS = ['T-shirt', 'Shirt', 'Sweater', 'Hoodie'];
const LAYERS = ['Jacket', 'Blazer', 'Coat'];
const WAIST = 23;
const SIDE = 14;
const EDGE = 2.5;

export const isLayer = (type: string | null) => groupOfType(type) === 'Layers';
// Taking the jacket off only makes sense when there is something under it.
export const hasJacket = (types: (string | null)[]) => types.some(isLayer) && types.some((t) => groupOfType(t) === 'Tops');

// Pieces that can be worn open. A T-shirt has nothing to undo.
export const canOpen = (type: string | null) => type !== 'T-shirt' && (groupOfType(type) === 'Tops' || isLayer(type));
// The pieces of this outfit that can be shown open, outermost first. There has to be something under them, or the gap would show nobody.
// A shirt with a tie on it stays closed.
export const openable = <P extends { type: string | null; open?: unknown }>(pieces: P[]) =>
  [...TOPS, ...LAYERS].map((t) => pieces.find((p) => p.type === t)).filter((p) => !!p).filter((p, i) => i > 0 && !!p.open && canOpen(p.type) && !(p.type === 'Shirt' && pieces.some((t) => t.type === 'Tie'))).reverse();
// Whether a tie's photo shows it tied: a knot with one end hanging. One laid flat or rolled up is much longer or wider than that.
const isTied = ({ width, height }: Shape) => height > width * 3.5 && height < width * 12;

const grow = (s: Shape, by: number): Shape => ({ ...s, width: s.width * by, height: s.height * by });

// How far down the shoulders start, as a part of the height. Above 0 only when there is a hood, which is narrow and then suddenly widens.
export function collar(type: string | null, { sides }: Shape) {
  if (!sides || (type !== 'Hoodie' && !isLayer(type))) return 0;
  const n = sides.length;
  const hood = sides[Math.round(n * .17)];
  const chest = Math.max(...sides.slice(Math.round(n * .3), Math.round(n * .45)));
  if (hood > chest * .64) return 0;
  const wide = sides.findIndex((s, i) => i > n * .1 && s >= hood + (chest - hood) * .3);
  return wide > 0 && wide < n * .45 ? wide / n : 0;
}

// How much smaller something has to be drawn to stay inside the outline of what is worn over it. Both hang from the shoulders.
// The first two inches do not count, because a collar may show.
function within(inner: [Piece, Shape], outer: [Piece, Shape], least: number) {
  const half = ([p, s]: [Piece, Shape], y: number) => {
    const at = y / s.height + collar(p.type, s);
    return at >= 1 ? null : s.sides ? s.sides[Math.floor(at * s.sides.length)] * s.width : s.width / 2;
  };
  for (let k = 1; k > least; k -= .02) {
    let fits = true;
    for (let y = 2; fits; y += .5) {
      const [a, b] = [half(inner, y / k), half(outer, y)];
      if (a === null || b === null) break;
      fits = a * k <= b;
    }
    if (fits) return k;
  }
  return least;
}

// The first spot is at the back. Taking the jacket off leaves everything else where it was. Only what
// is under a jacket is drawn smaller if it would stick out. A piece is shown open unless it is in shut.
// Opening or closing one moves nothing else, so its closed shape decides the sizes, and there is always room for both.
export function arrange(pieces: Piece[], jacket = true, shut: ReadonlySet<string> = new Set()): Figure {
  const opens = new Map(openable(pieces).map((p) => [p.id, p.open!]));
  // The open photo is of the same garment, so it is drawn at the same height, from the same place.
  const opened = (p: { id: string; height: number }) => { const o = opens.get(p.id); return o && grow(o, p.height / o.height); };
  const widest = (id: string, s: Shape) => Math.max(s.width, opened({ id, height: s.height })?.width ?? 0);
  // Length is measured from the shoulders, so a hood does not make the rest of the garment smaller.
  const size = ({ type, shape }: Piece): Shape => {
    const [length, across] = SIZES[type ?? ''] ?? [SIDE, SIDE];
    return grow(shape, Math.min(length / (shape.height * (1 - collar(type, shape))), across / shape.width));
  };
  // One of each kind is worn. A second pair of shoes, for example, goes beside the outfit, so nothing is ever hidden behind its twin.
  const worn = new Map<string, Piece>();
  const beside: Piece[] = [];
  for (const p of pieces) {
    const group = groupOfType(p.type);
    const place = group === 'Tops' || group === 'Layers' ? p.type! : group === 'Bottoms' || group === 'Shoes' ? group
      : p.type === 'Hat' || (p.type === 'Tie' && isTied(p.shape) && pieces.some((s) => s.type === 'Shirt')) ? p.type : null;
    if (place && !worn.has(place)) worn.set(place, p);
    else beside.push(p);
  }
  const spots: (Spot & { layer?: boolean })[] = [];
  const put = (p: Piece, y: number, s: Shape, layer = false) => spots.push({ id: p.id, x: -s.width / 2, y, width: s.width, height: s.height, layer });

  // From the skin outward.
  const upper: [Piece, Shape][] = [];
  for (const type of [...TOPS, ...LAYERS]) {
    const p = worn.get(type);
    if (!p) continue;
    let s = size(p);
    const under = Math.max(0, ...upper.map(([q, u]) => widest(q.id, u)));
    // A jacket has to cover what is under it. Cuts differ, so this meets halfway between the right length and the right width.
    if (isLayer(type) && under) {
      const wider = under * 1.08 / s.width;
      s = grow(s, Math.min(1.3, Math.max(.9, wider, Math.sqrt(wider))));
    }
    upper.push([p, s]);
  }
  const drawn = (list: [Piece, Shape][]) => {
    const out: [Piece, Shape][] = [];
    for (const one of [...list].reverse()) {
      const over = out[0];
      if (!over) { out.unshift(one); continue; }
      // Under a sweater, only the collar shows. Under something open, a top still has to reach the pants.
      const least = isLayer(over[0].type) || opens.has(over[0].id) ? .74 : .55;
      const wide = opened({ id: one[0].id, height: one[1].height });
      out.unshift([one[0], grow(one[1], Math.min(within(one, over, least), wide ? within([one[0], wide], over, least) : 1))]);
    }
    return out;
  };
  const tops = upper.filter(([p]) => !isLayer(p.type));
  const [dressed, bare] = [drawn(upper), drawn(tops)];
  const falls = ([p, s]: [Piece, Shape]) => s.height * (1 - collar(p.type, s));
  const last = tops.length ? dressed[tops.length - 1] : dressed[0];
  let waist = last ? Math.min(WAIST, falls(last) - 2) : 0;
  // What shows through an open top has to reach the pants too.
  for (let i = tops.length - 1; i > 0 && opens.has(dressed[i][0].id); i--) waist = Math.min(waist, falls(dressed[i - 1]) - 1);
  const [bottoms, shoes, hat] = [worn.get('Bottoms'), worn.get('Shoes'), worn.get('Hat')];
  const legs = bottoms && size(bottoms);
  // Pants fall over the shoes. Under shorts there is a gap, where the leg would be.
  const long = !!bottoms && bottoms.type !== 'Shorts';
  const floor = legs ? waist + legs.height + (long ? -3 : 3) : upper.length ? Math.max(...upper.map(falls)) + 3 : 0;
  if (shoes) put(shoes, floor, size(shoes));
  if (bottoms) put(bottoms, waist, legs!);
  const rise = ([p, s]: [Piece, Shape]) => -s.height * collar(p.type, s);
  // The knot sits at the shirt's collar button, and the tip at the waist. Whatever is worn over the shirt also covers the tie.
  const tie = worn.get('Tie');
  const hang = ([, s]: [Piece, Shape]) => { const y = s.height * .05; return { y, shape: grow(tie!.shape, (waist + .5 - y) / tie!.shape.height) }; };
  for (const u of dressed) {
    put(u[0], rise(u), u[1], isLayer(u[0].type));
    if (tie && u[0].type === 'Shirt') { const { y, shape } = hang(u); put(tie, y, shape); }
  }
  if (hat) { const s = size(hat); put(hat, -s.height - 1.5, s); }
  // Tops at the size they have without the jacket. The frame has room for both.
  const without = new Map(bare.map((b) => [b[0].id, { x: -b[1].width / 2, y: rise(b), width: b[1].width, height: b[1].height }]));

  const plain = tie && bare.find(([p]) => p.type === 'Shirt');
  if (plain) { const { y, shape: { width, height } } = hang(plain); without.set(tie.id, { x: -width / 2, y, width, height }); }

  // Everything else goes in columns beside the legs, right side first.
  let [top, bottom] = spots.length ? [Math.min(...spots.map((s) => s.y)), Math.max(...spots.map((s) => s.y + s.height))] : [0, 0];
  if (!spots.length) {
    const across = Math.ceil(Math.sqrt(beside.length));
    beside.forEach((p, i) => {
      const { width, height } = size(p);
      const s = { width, height };
      spots.push({ id: p.id, x: (i % across) * (SIDE + 2) + (SIDE - s.width) / 2, y: Math.floor(i / across) * (SIDE + 2) + (SIDE - s.height) / 2, ...s });
    });
  } else {
    const start = legs && upper.length ? waist + 5 : top;
    const slot = Math.min(SIDE + 2, Math.max(8, (bottom - start) / Math.ceil(beside.length / 2)));
    const body = [...spots];
    beside.forEach((p, i) => {
      const full = size(p);
      const { width, height } = grow(full, Math.min(1, (slot - 1) / full.height));
      const s = { width, height };
      const y = start + Math.floor(i / 2) * slot + (slot - s.height) / 2;
      const near = Math.max(0, ...body.filter((b) => b.y < y + s.height && b.y + b.height > y).map((b) => widest(b.id, b) / 2));
      spots.push({ id: p.id, x: i % 2 ? -near - 1.5 - s.width : near + 1.5, y, ...s });
    });
  }

  // The frame is 3 by 4, like every photo in the app, and always holds every piece whole.
  const room = [...spots, ...[...without].map(([id, s]) => ({ id, ...s }))].map((s) => {
    const extra = (widest(s.id, s) - s.width) / 2;
    return { ...s, x: s.x - extra, width: s.width + extra * 2 };
  });
  top = Math.min(0, ...room.map((s) => s.y));
  bottom = Math.max(1, ...room.map((s) => s.y + s.height));
  const [left, right] = [Math.min(...room.map((s) => s.x)), Math.max(...room.map((s) => s.x + s.width))];
  const middle = worn.size ? 0 : (left + right) / 2;
  const half = Math.max(1, right - middle, middle - left);
  const height = Math.max(bottom - top + EDGE * 2, (half * 2 + EDGE * 2) * 4 / 3);
  const width = height * 3 / 4;
  const dy = (height - (bottom - top)) / 2 - top;
  return {
    width, height,
    spots: spots.filter((s) => jacket || !s.layer).map(({ layer, ...s }) => {
      const closed = jacket ? s : { ...s, ...without.get(s.id) };
      const wide = shut.has(s.id) ? undefined : opened(closed);
      const now = wide ? { ...closed, x: -wide.width / 2, width: wide.width, open: true } : closed;
      return { ...now, x: now.x - middle + width / 2, y: now.y + dy };
    }),
  };
}
