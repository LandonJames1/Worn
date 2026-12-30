import { expect, test } from 'vitest';
import { allowed, choicesFor, sayColors, sayFit } from '../shared/lists';
import type { Item } from '../app/src/api';
import { EVERYTHING, matches, missingCount, options } from '../app/src/filter';
import type { View } from '../app/src/filter';

const item = (id: string, d: Partial<Item>): Item => ({
  id, archived: false, name: null, mainPhotoId: '', photos: [], type: null, fit: null, sleeves: null, color: null, pattern: null, brand: null, size: null, fits: null, spots: null, material: null, ...d });
const items = [
  item('tee', { type: 'T-shirt', fit: 'Baggy', sleeves: 'Short sleeve', color: 'White', brand: 'Gap', size: 'M' }),
  item('oxford', { type: 'Shirt', color: 'Blue', pattern: 'Solid', brand: 'gap', size: 'L' }),
  item('jeans', { type: 'Jeans', fit: 'Wide leg', color: 'Blue', brand: "Levi's", size: '32' }),
  item('coat', { name: 'Wedding coat from Rome', type: 'Coat', color: 'Tan', brand: 'Hermès' }),
];
const find = (v: Partial<View>) => items.filter((i) => matches(i, { ...EVERYTHING, ...v })).map((i) => i.id);

test('how things fit', () => {
  expect(choicesFor('spots', 'Jeans')).toEqual(['Waist', 'Hips', 'Length']);
  expect(['Shirt', 'Shoes', 'Hat', 'Bag', null].map((t) => choicesFor('fits', t).length)).toEqual([3, 3, 3, 0, 0]);
  expect([allowed('spots', 'Shoulders, Sleeves'), allowed('spots', 'Sleeves, Sleeves'), allowed('spots', 'Ears'), allowed('fits', 'Too big'), allowed('fits', 'Huge')]).toEqual([true, false, false, true, false]);
  expect(sayFit({ fits: 'Too big', spots: 'Shoulders, Sleeves, Length' })).toBe('Too big: shoulders, sleeves, and length');
  expect([sayFit({ fits: 'Just right', spots: null }), sayFit({})]).toEqual(['Just right', '']);
  const mine = [item('a', { type: 'Shirt', fits: 'Too big' }), item('b', { type: 'Shirt' }), item('c', { type: 'Bag' })];
  expect(mine.filter((i) => matches(i, { ...EVERYTHING, fits: ['Too big'] })).map((i) => i.id)).toEqual(['a']);
  expect(missingCount(mine, EVERYTHING, 'fits')).toBe(1);
});

test('not worn yet', () => {
  const worn = [item('a', { type: 'Shirt', worn: { times: 2, last: '2026-12-28' } }), item('b', { type: 'Shirt', worn: null }), item('c', { type: 'Jeans' })];
  expect(worn.filter((i) => matches(i, { ...EVERYTHING, unworn: true })).map((i) => i.id)).toEqual(['b', 'c']);
  expect(worn.filter((i) => matches(i, EVERYTHING))).toHaveLength(3);
});

test('search', () => {
  expect(find({})).toHaveLength(4);
  for (const text of ['t-shirt', 'T shirt', 'tshirt']) expect(find({ text })).toEqual(['tee']);
  expect(find({ text: 'levis' })).toEqual(['jeans']);
  expect(find({ text: ' HERMES ' })).toEqual(['coat']);
  expect(find({ text: 'gap blue' })).toEqual(['oxford']);
  expect(find({ text: 'tops' })).toEqual(['tee', 'oxford']);
  expect(find({ text: 'rome wed' })).toEqual(['coat']);
  expect(find({ text: 'zebra' })).toEqual([]);
  // Brands, however they are written, including ones Claude only suggested so far.
  const brands = [item('beaver', { type: 'T-shirt', brand: "Buc-ee's" }), item('sicko', { suggestion: { brand: 'SICKOS' } as Item['suggestion'] }),
    item('corrected', { brand: 'Gap', suggestion: { brand: 'SICKOS' } as Item['suggestion'] })];
  const by = (text: string) => brands.filter((i) => matches(i, { ...EVERYTHING, text })).map((i) => i.id);
  for (const text of ['bucees', "Buc-ee's", 'buc-ees', 'buc']) expect(by(text), text).toEqual(['beaver']);
  expect(by('sickos')).toEqual(['sicko']);
});
test('filters widen within one kind and narrow across kinds', () => {
  expect(find({ color: ['White', 'Blue'] })).toEqual(['tee', 'oxford', 'jeans']);
  expect(find({ color: ['White', 'Blue'], brand: ['Gap'] })).toEqual(['tee', 'oxford']);
  expect(find({ color: ['Blue'], group: ['Bottoms'] })).toEqual(['jeans']);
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
test('an item is found by any of its colors', () => {
  const flag = item('flag', { type: 'T-shirt', color: 'Navy, White, Red' });
  for (const color of ['Navy', 'White', 'Red']) expect(matches(flag, { ...EVERYTHING, color: [color] })).toBe(true);
  expect(matches(flag, { ...EVERYTHING, color: ['Green'] })).toBe(false);
  expect(matches(flag, { ...EVERYTHING, text: 'red navy' })).toBe(true);
  expect(options([flag], EVERYTHING, 'color').map((o) => o.value)).toEqual(['White', 'Navy', 'Red']);
  expect(['Navy', 'Navy, White', 'Navy, White, Red', 'Navy, White, Red, Tan'].map(sayColors)).toEqual(['Navy', 'Navy and white', 'Navy, white, and red', 'Navy, white, red, and tan']);
  expect(sayColors('Camo, Black')).toBe('Camo and black');
  expect([allowed('color', 'Navy, White'), allowed('color', 'Navy, Navy'), allowed('color', 'Navy, Mauve'), allowed('color', 'Multicolor')]).toEqual([true, false, false, false]);
});
test('choices show how many items each would give', () => {
  expect(options(items, EVERYTHING, 'brand')).toEqual([{ value: 'Gap', count: 2 }, { value: 'Hermès', count: 1 }, { value: "Levi's", count: 1 }]);
  expect(options(items, { ...EVERYTHING, brand: ['Gap'], color: ['White'] }, 'color')).toEqual([
    { value: 'White', count: 1 }, { value: 'Blue', count: 1 }, { value: 'Tan', count: 0 }]);
  expect(missingCount(items, EVERYTHING, 'material')).toBe(4);
});
