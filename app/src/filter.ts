import { COLORS, FIELDS, GROUPS, PATTERNS, TYPES } from '../../shared/lists';
import type { Field, Group } from '../../shared/lists';
import type { Item } from './api';

export const FACETS = ['type', 'color', 'pattern', 'brand', 'size'] as const;
export type Facet = (typeof FACETS)[number];
export const CAN_MISS = FIELDS.filter((f) => f !== 'type' && f !== 'name');
export type View = { text: string; group: Group | null; missing: Field[] } & Record<Facet, string[]>;
export const EVERYTHING: View = { text: '', group: null, missing: [], type: [], color: [], pattern: [], brand: [], size: [] };

export const groupOf = (item: Item) =>
  (Object.keys(GROUPS) as Group[]).find((g) => (GROUPS[g] as readonly string[]).includes(item.type ?? ''));

// "T-shirt", "t shirt", and "tshirt" all match, with or without accents and capitals.
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/\bt[ -]shirt/g, 'tshirt');
const same = (a: string, b: string) => plain(a) === plain(b);
const searchable = (item: Item) => {
  const words = [groupOf(item), ...FIELDS.map((f) => item[f])].filter(Boolean).join(' ');
  return `${plain(words)} ${words.toLowerCase()}`;
};

// Choices within one filter widen the result. Different filters narrow it.
export function matches(item: Item, v: View) {
  const text = searchable(item);
  return plain(v.text).split(/\s+/).every((w) => text.includes(w))
    && (!v.group || groupOf(item) === v.group)
    && FACETS.every((f) => !v[f].length || v[f].some((x) => item[f] !== null && same(x, item[f])))
    && (!v.missing.length || v.missing.some((f) => !item[f]));
}

// The values worth offering for one filter, with how many items each would show.
export function options(items: Item[], v: View, facet: Facet) {
  const order: readonly string[] | undefined = { type: TYPES, color: Object.keys(COLORS), pattern: PATTERNS, brand: undefined, size: undefined }[facet];
  const found: string[] = [];
  for (const x of [...items.map((i) => i[facet]), ...v[facet]]) if (x && !found.some((y) => same(x, y))) found.push(x);
  found.sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b, undefined, { numeric: true })));
  return found.map((value) => ({ value, count: items.filter((i) => matches(i, { ...v, [facet]: [value] })).length }));
}
export const missingCount = (items: Item[], v: View, f: Field) => items.filter((i) => matches(i, { ...v, missing: [f] })).length;

export const flip = <T extends string>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export const filtersOn = (v: View) => FACETS.reduce((n, f) => n + v[f].length, v.missing.length);
export const narrowed = (v: View) => !!v.text.trim() || !!v.group || filtersOn(v) > 0;
