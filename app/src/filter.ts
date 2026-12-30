import { CHOICES, FIELDS, GROUPS, SUGGESTED, applies, groupOfType, splitColors } from '../../shared/lists';
import type { Field } from '../../shared/lists';
import type { Item } from './api';

export const FACETS = ['group', 'type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'size', 'fits'] as const;
export type Facet = (typeof FACETS)[number];
export const CAN_MISS = FIELDS.filter((f) => f !== 'type' && f !== 'name' && f !== 'spots');
export type View = { text: string; missing: Field[]; unworn: boolean } & Record<Facet, string[]>;
export const EVERYTHING: View = { text: '', missing: [], unworn: false, group: [], type: [], fit: [], sleeves: [], color: [], pattern: [], brand: [], size: [], fits: [] };

export const groupOf = (item: Item) => groupOfType(item.type);

// "T-shirt", "t shirt", and "tshirt" all match, with or without accents and capitals.
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/\bt[ -]shirt/g, 'tshirt');
const same = (a: string, b: string) => plain(a) === plain(b);
const searchable = (item: Item) => {
  // What Claude suggested counts until something else is entered, so an item can be found before it is reviewed.
  const words = [groupOf(item), ...SUGGESTED.map((f) => item[f] || item.suggestion?.[f])].filter(Boolean).join(' ');
  // "Buc-ee's" is also found by "bucees", and "Old Navy" by "oldnavy".
  const brand = plain(item.brand || item.suggestion?.brand || '').replace(/[^\p{L}\p{N}]/gu, '');
  return `${plain(words)} ${words.toLowerCase()} ${brand}`;
};

const valuesOf = (item: Item, f: Facet) => {
  if (f === 'color') return splitColors(item.color);
  const value = f === 'group' ? groupOf(item) : item[f];
  return value ? [value] : [];
};

// Choices within one filter widen the result. Different filters narrow it.
export function matches(item: Item, v: View) {
  const text = searchable(item);
  return plain(v.text).split(/\s+/).every((w) => text.includes(w))
    && FACETS.every((f) => !v[f].length || v[f].some((x) => valuesOf(item, f).some((y) => same(x, y))))
    && (!v.unworn || !item.worn)
    && (!v.missing.length || v.missing.some((f) => !item[f] && applies(f, item.type)));
}

// The values worth offering for one filter, with how many items each would show.
export function options(items: Item[], v: View, facet: Facet) {
  const order: readonly string[] | undefined = facet === 'group' ? Object.keys(GROUPS) : CHOICES[facet];
  const found: string[] = [];
  for (const x of [...items.flatMap((i) => valuesOf(i, facet)), ...v[facet]]) if (x && !found.some((y) => same(x, y))) found.push(x);
  found.sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b, undefined, { numeric: true })));
  return found.map((value) => ({ value, count: items.filter((i) => matches(i, { ...v, [facet]: [value] })).length }));
}
export const missingCount = (items: Item[], v: View, f: Field) => items.filter((i) => matches(i, { ...v, missing: [f] })).length;

export const flip = <T extends string>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export const filtersOn = (v: View) => FACETS.reduce((n, f) => n + v[f].length, v.missing.length + Number(v.unworn));
export const narrowed = (v: View) => !!v.text.trim() || filtersOn(v) > 0;
