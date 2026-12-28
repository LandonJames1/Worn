import { expect, test } from 'vitest';
import { choicesFor } from '../shared/lists';
import type { Item } from '../app/src/api';
import { EVERYTHING, matches, missingCount, options } from '../app/src/filter';
import type { View } from '../app/src/filter';

const item = (id: string, d: Partial<Item>): Item => ({
  id, archived: false, name: null, mainPhotoId: '', photos: [], type: null, fit: null, sleeves: null, color: null, pattern: null, brand: null, size: null, material: null, ...d });
const items = [
  item('tee', { type: 'T-shirt', fit: 'Baggy', sleeves: 'Short sleeve', color: 'White', brand: 'Gap', size: 'M' }),
  item('oxford', { type: 'Shirt', color: 'Blue', pattern: 'Solid', brand: 'gap', size: 'L' }),
  item('jeans', { type: 'Jeans', fit: 'Wide leg', color: 'Blue', brand: "Levi's", size: '32' }),
  item('coat', { name: 'Wedding coat from Rome', type: 'Coat', color: 'Tan', brand: 'Hermès' }),
];
const find = (v: Partial<View>) => items.filter((i) => matches(i, { ...EVERYTHING, ...v })).map((i) => i.id);

test('search', () => {
  expect(find({})).toHaveLength(4);
  for (const text of ['t-shirt', 'T shirt', 'tshirt']) expect(find({ text })).toEqual(['tee']);
  expect(find({ text: 'levis' })).toEqual(['jeans']);
  expect(find({ text: ' HERMES ' })).toEqual(['coat']);
  expect(find({ text: 'gap blue' })).toEqual(['oxford']);
  expect(find({ text: 'tops' })).toEqual(['tee', 'oxford']);
  expect(find({ text: 'rome wed' })).toEqual(['coat']);
  expect(find({ text: 'zebra' })).toEqual([]);
});
test('filters widen within one kind and narrow across kinds', () => {
  expect(find({ color: ['White', 'Blue'] })).toEqual(['tee', 'oxford', 'jeans']);
  expect(find({ color: ['White', 'Blue'], brand: ['Gap'] })).toEqual(['tee', 'oxford']);
  expect(find({ color: ['Blue'], group: 'Bottoms' })).toEqual(['jeans']);
  expect(find({ missing: ['size'] })).toEqual(['coat']);
  expect(find({ missing: ['size', 'pattern'], color: ['Blue'] })).toEqual(['jeans']);
});
test('fit and sleeves apart from type', () => {
  expect(find({ type: ['T-shirt'], fit: ['Baggy'] })).toEqual(['tee']);
  expect(find({ type: ['T-shirt'], fit: ['Tight'] })).toEqual([]);
  expect(find({ text: 'baggy short sleeve' })).toEqual(['tee']);
  expect(find({ text: 'wide leg jeans' })).toEqual(['jeans']);
  // Only counts as missing where it applies: jeans have no sleeves, and neither do coats here.
  expect(find({ missing: ['sleeves'] })).toEqual(['oxford']);
  expect(find({ missing: ['fit'] })).toEqual(['oxford', 'coat']);
  expect(options(items, EVERYTHING, 'fit').map((o) => o.value)).toEqual(['Baggy', 'Wide leg']);
  expect(choicesFor('fit', 'Bag')).toEqual([]);
  // A closet saved on the phone by an older version has no fit at all.
  const old = { ...items[0], fit: undefined } as unknown as Item;
  expect(matches(old, { ...EVERYTHING, fit: ['Baggy'] })).toBe(false);
});
test('choices show how many items each would give', () => {
  expect(options(items, EVERYTHING, 'brand')).toEqual([{ value: 'Gap', count: 2 }, { value: 'Hermès', count: 1 }, { value: "Levi's", count: 1 }]);
  expect(options(items, { ...EVERYTHING, brand: ['Gap'], color: ['White'] }, 'color')).toEqual([
    { value: 'White', count: 1 }, { value: 'Blue', count: 1 }, { value: 'Tan', count: 0 }]);
  expect(missingCount(items, EVERYTHING, 'material')).toBe(4);
});
