import { expect, test } from 'vitest';
import type { Item } from '../app/src/api';
import { EVERYTHING, matches, missingCount, options } from '../app/src/filter';
import type { View } from '../app/src/filter';

const item = (id: string, d: Partial<Item>): Item => ({
  id, archived: false, name: null, mainPhotoId: '', photos: [], type: null, color: null, pattern: null, brand: null, size: null, material: null, ...d });
const items = [
  item('tee', { type: 'T-shirt', color: 'White', brand: 'Gap', size: 'M' }),
  item('oxford', { type: 'Shirt', color: 'Blue', pattern: 'Solid', brand: 'gap', size: 'L' }),
  item('jeans', { type: 'Jeans', color: 'Blue', brand: "Levi's", size: '32' }),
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
test('choices show how many items each would give', () => {
  expect(options(items, EVERYTHING, 'brand')).toEqual([{ value: 'Gap', count: 2 }, { value: 'Hermès', count: 1 }, { value: "Levi's", count: 1 }]);
  expect(options(items, { ...EVERYTHING, brand: ['Gap'], color: ['White'] }, 'color')).toEqual([
    { value: 'White', count: 1 }, { value: 'Blue', count: 1 }, { value: 'Tan', count: 0 }]);
  expect(missingCount(items, EVERYTHING, 'material')).toBe(4);
});
