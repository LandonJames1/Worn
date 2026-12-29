import { expect, test } from 'vitest';
import { arrange, hasJacket } from '../shared/figure';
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
