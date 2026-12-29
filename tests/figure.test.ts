import { expect, test } from 'vitest';
import { arrange, canOpen, collar, hasJacket, openable } from '../shared/figure';
import { TYPES } from '../shared/lists';

const SHAPES: Record<string, [number, number]> = { Jeans: [40, 100], Pants: [40, 100], Shorts: [86, 100], Shoes: [128, 100], 'T-shirt': [120, 90], Coat: [63, 100] };
const piece = (type: string | null, id = String(type), [width, height] = SHAPES[type ?? ''] ?? [75, 100]) => ({ id, type, shape: { width, height } });
const at = (f: ReturnType<typeof arrange>, id: string) => f.spots.find((s) => s.id === id)!;

test('worn from collar to floor, each piece over the one it covers', () => {
  const f = arrange(['Coat', 'Shoes', 'Shirt', 'Jeans', 'T-shirt', 'Hat'].map((t) => piece(t)));
  expect(f.spots.map((s) => s.id)).toEqual(['Shoes', 'Jeans', 'T-shirt', 'Shirt', 'Coat', 'Hat']);
  const [hat, shirt, jeans, shoes, coat] = ['Hat', 'Shirt', 'Jeans', 'Shoes', 'Coat'].map((t) => at(f, t));
  expect(hat.y + hat.height).toBeLessThan(shirt.y);
  expect(jeans.y).toBeGreaterThan(shirt.y);
  expect(jeans.y).toBeLessThan(shirt.y + shirt.height);
  expect(shoes.y).toBeLessThan(jeans.y + jeans.height);
  expect(shoes.y + shoes.height).toBeGreaterThan(jeans.y + jeans.height);
  for (const s of f.spots) expect(s.x + s.width / 2).toBeCloseTo(f.width / 2);
  for (const inner of ['Shirt', 'T-shirt']) expect(coat.width).toBeGreaterThan(at(f, inner).width);
});

test('taking the jacket off moves nothing else, and a top with wide sleeves gets its full size back', () => {
  const tee = [piece('Coat'), piece('T-shirt'), piece('Jeans')];
  const [covered, alone] = [arrange(tee), arrange(tee, false)];
  expect(at(covered, 'T-shirt').width).toBeLessThan(at(alone, 'T-shirt').width);
  expect(at(covered, 'T-shirt').y + at(covered, 'T-shirt').height).toBeGreaterThan(at(covered, 'Jeans').y - 1);
  expect(at(covered, 'Jeans')).toEqual(at(alone, 'Jeans'));
  const pieces = ['Coat', 'Shoes', 'Shirt', 'Jeans', 'Bag'].map((t) => piece(t));
  const [on, off] = [arrange(pieces), arrange(pieces, false)];
  expect(off).toEqual({ ...on, spots: on.spots.filter((s) => s.id !== 'Coat') });
  expect(hasJacket(['Coat', 'Shirt'])).toBe(true);
  for (const none of [['Coat', 'Jeans'], ['Shirt', 'Jeans'], [], [null]]) expect(hasJacket(none)).toBe(false);
});

test('a second one of the same kind goes beside the outfit, not behind its twin', () => {
  const f = arrange([piece('Shirt'), piece('Jeans'), piece('Jeans', 'more jeans'), piece('Shoes'), piece('Shoes', 'more shoes'), piece(null, 'new')]);
  const jeans = at(f, 'Jeans');
  for (const id of ['more jeans', 'more shoes', 'new']) {
    const s = at(f, id);
    expect(s.x >= jeans.x + jeans.width || s.x + s.width <= jeans.x, id).toBe(true);
  }
});

test('every piece is whole, in proportion, and inside a 3 by 4 frame, whatever the outfit', () => {
  const kinds = [...TYPES, null];
  let seed = 7;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let round = 0; round < 3000; round++) {
    const pieces = Array.from({ length: round % 13 + 1 }, (_, i) => piece(kinds[random(kinds.length)], String(i), [20 + random(300), 20 + random(300)]));
    const f = arrange(pieces);
    expect(f.width / f.height).toBeCloseTo(.75);
    expect(f.spots.map((s) => s.id).sort()).toEqual(pieces.map((p) => p.id).sort());
    for (const s of f.spots) {
      const { shape } = pieces.find((p) => p.id === s.id)!;
      expect(s.width / s.height).toBeCloseTo(shape.width / shape.height);
      expect(Math.min(s.x, s.y)).toBeGreaterThan(0);
      expect(s.x + s.width).toBeLessThan(f.width);
      expect(s.y + s.height).toBeLessThan(f.height);
    }
  }
});

// Outlines like real photos: a puffer with a hood, a wide sweater with its sleeves down, and a T-shirt with its sleeves out.
const outline = (list: [number, number][]) => Array.from({ length: 48 }, (_, i) => {
  const y = i / 47;
  const b = list.findIndex(([at]) => at >= y);
  if (b <= 0) return list[0][1];
  const [[y0, a], [y1, c]] = [list[b - 1], list[b]];
  return a + (c - a) * (y - y0) / (y1 - y0);
});
const PUFFER = { width: 295, height: 345, sides: outline([[0, .05], [.08, .13], [.24, .15], [.3, .28], [.6, .42], [.95, .5], [1, .45]]) };
const SWEATER = { width: 270, height: 300, sides: outline([[0, .15], [.05, .25], [.2, .4], [.6, .48], [1, .5]]) };
const TEE = { width: 120, height: 100, sides: outline([[0, .1], [.05, .2], [.28, .5], [.36, .42], [.38, .3], [1, .3]]) };

test('a hood goes above the shoulders, and only a hood', () => {
  expect(collar('Jacket', PUFFER)).toBeGreaterThan(.2);
  expect(collar('Jacket', PUFFER)).toBeLessThan(.34);
  for (const [type, shape] of [['Jacket', SWEATER], ['Coat', { ...SWEATER, sides: undefined }], ['T-shirt', PUFFER], ['Sweater', SWEATER]] as const) expect(collar(type, shape)).toBe(0);
});

test('a jacket covers a wide sweater, and a T-shirt stays inside the sweater', () => {
  const pieces = [{ id: 'jacket', type: 'Jacket', shape: PUFFER }, { id: 'sweater', type: 'Sweater', shape: SWEATER }, { id: 'tee', type: 'T-shirt', shape: TEE }, piece('Pants'), piece('Hat')];
  const reach = (s: { y: number; width: number; height: number }, shape: { sides: number[] }, y: number) => {
    const n = Math.floor((y - s.y) / s.height * 48);
    return n < 0 || n > 47 ? null : shape.sides[n] * s.width;
  };
  for (const jacket of [true, false]) {
    const f = arrange(pieces, jacket);
    const [j, s, t] = [f.spots.find((x) => x.id === 'jacket'), at(f, 'sweater'), at(f, 't' + 'ee')];
    for (let y = s.y + 2.5; y < s.y + s.height; y += .5) {
      const sweater = reach(s, SWEATER, y)!;
      const over = j && reach(j, PUFFER, y);
      if (over) expect(sweater, `sweater at ${y}`).toBeLessThanOrEqual(over + .6);
      const tee = reach(t, TEE, y);
      if (tee) expect(tee, `T-shirt at ${y}`).toBeLessThanOrEqual(sweater + .6);
    }
    // The hood rises above the collar, and the pants still meet the top.
    if (j) expect(j.y).toBeLessThan(s.y - 4);
    expect(at(f, 'Pants').y).toBeLessThan(s.y + s.height);
    expect(at(f, 'Pants').height).toBeGreaterThan(s.height);
  }
});

test('only a piece with an open photo and something under it can be open', () => {
  const of = (...list: [string, boolean][]) => openable(list.map(([type, open]) => ({ type, open: open || undefined }))).map((p) => p.type);
  expect(of(['T-shirt', false], ['Shirt', true], ['Jacket', true])).toEqual(['Jacket', 'Shirt']);
  expect(of(['Shirt', true], ['Jeans', false])).toEqual([]);
  expect(of(['Shirt', true], ['Jacket', false])).toEqual([]);
  expect(['Shirt', 'Hoodie', 'Sweater', 'Coat', 'T-shirt', 'Jeans', null].map(canOpen)).toEqual([true, true, true, true, false, false, false]);
});

test('opening or closing a piece moves nothing else, and everything stays in the frame', () => {
  // The same garments, wider once open.
  const open = (type: string) => ({ ...piece(type), open: { width: 95, height: 100 } });
  for (const pieces of [
    [piece('T-shirt'), open('Shirt'), piece('Jeans'), piece('Bag'), piece('Belt')],
    [piece('T-shirt'), open('Shirt'), { id: 'Jacket', type: 'Jacket', shape: PUFFER, open: { ...PUFFER, width: 360 } }, piece('Shorts'), piece('Hat')],
  ]) {
    for (const jacket of [true, false]) {
      const ids = openable(pieces).map((p) => p.id);
      const both = [new Set<string>(), new Set(ids)].map((shut) => arrange(pieces, jacket, shut));
      const [opened, closed] = both;
      expect([opened.width, opened.height]).toEqual([closed.width, closed.height]);
      for (const s of opened.spots) {
        const other = at(closed, s.id);
        if (!ids.includes(s.id)) { expect(s).toEqual(other); continue; }
        expect([s.open, other.open]).toEqual([true, undefined]);
        expect([s.y, s.height]).toEqual([other.y, other.height]);
        expect(s.x + s.width / 2).toBeCloseTo(other.x + other.width / 2);
        expect(s.width).toBeGreaterThan(other.width);
      }
      for (const f of both) for (const s of f.spots) {
        expect(Math.min(s.x, s.y)).toBeGreaterThan(0);
        expect(s.x + s.width).toBeLessThan(f.width);
        expect(s.y + s.height).toBeLessThan(f.height);
      }
      // No bare skin between the T-shirt and the pants.
      const legs = opened.spots.find((s) => s.id === 'Jeans' || s.id === 'Shorts')!;
      expect(at(opened, 'T-shirt').y + at(opened, 'T-shirt').height).toBeGreaterThan(legs.y);
    }
  }
});

test('a tied tie hangs from the shirt collar to the waist, over the shirt and under everything else', () => {
  const tie = { id: 'tie', type: 'Tie', shape: { width: 14, height: 100 } };
  const pieces = [tie, piece('Shirt'), piece('Sweater'), piece('Blazer'), piece('Pants')];
  for (const [list, order] of [[pieces, ['Pants', 'Shirt', 'tie', 'Sweater', 'Blazer']], [pieces.filter((p) => p.type !== 'Sweater'), ['Pants', 'Shirt', 'tie', 'Blazer']]] as const) {
    for (const jacket of [true, false]) {
      const f = arrange([...list], jacket);
      expect(f.spots.map((s) => s.id)).toEqual(order.filter((t) => jacket || t !== 'Blazer'));
      const [t, shirt, pants] = [at(f, 'tie'), at(f, 'Shirt'), at(f, 'Pants')];
      expect(t.x + t.width / 2).toBeCloseTo(f.width / 2);
      expect(t.y).toBeGreaterThan(shirt.y);
      expect(t.y - shirt.y).toBeLessThan(shirt.height * .08);
      expect(t.y + t.height - pants.y).toBeCloseTo(.5);
      expect(t.width / t.height).toBeCloseTo(.14);
    }
  }
});

test('a tie goes beside the outfit without a shirt, or when its photo shows it flat or rolled up', () => {
  const beside = (shape: { width: number; height: number }, top: string) => {
    const f = arrange([{ id: 'tie', type: 'Tie', shape }, piece(top), piece('Pants')]);
    const [t, body] = [at(f, 'tie'), at(f, 'Pants')];
    return t.x >= body.x + body.width || t.x + t.width <= body.x;
  };
  expect(beside({ width: 14, height: 100 }, 'Shirt')).toBe(false);
  expect(beside({ width: 14, height: 100 }, 'T-shirt')).toBe(true);
  for (const shape of [{ width: 75, height: 100 }, { width: 6, height: 100 }, { width: 100, height: 10 }]) expect(beside(shape, 'Shirt')).toBe(true);
});

test('a shirt with a tie stays closed', () => {
  const list = [{ type: 'T-shirt' }, { type: 'Shirt', open: true }, { type: 'Jacket', open: true }];
  expect(openable(list).map((p) => p.type)).toEqual(['Jacket', 'Shirt']);
  expect(openable([...list, { type: 'Tie' }]).map((p) => p.type)).toEqual(['Jacket']);
});
