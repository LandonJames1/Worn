// The owner approved these lists on 2026-12-27, and Tie on 2026-12-29.
export const GROUPS = {
  Tops: ['T-shirt', 'Shirt', 'Sweater', 'Hoodie'],
  Layers: ['Jacket', 'Coat', 'Blazer'],
  Bottoms: ['Jeans', 'Pants', 'Shorts'],
  Shoes: ['Shoes'],
  Accessories: ['Hat', 'Tie', 'Belt', 'Bag', 'Accessory'],
  Other: ['Other'],
} as const;
export type Group = keyof typeof GROUPS;
export const TYPES: readonly string[] = Object.values(GROUPS).flat();
export const COLORS: Readonly<Record<string, string>> = {
  White: '#ffffff', Black: '#111111', Gray: '#8f9193', Navy: '#25304a', Blue: '#4f7fc0', Green: '#5f7350', Brown: '#7a5230',
  Tan: '#c8ab80', Red: '#b3262e', Maroon: '#6b1f2c', Pink: '#e3a0b2', Purple: '#75559b', Orange: '#d97a2b', Yellow: '#e8c33f',
  Camo: 'conic-gradient(from 40deg, #4b5320 0 22%, #a08c5b 0 38%, #2f3320 0 55%, #6b5a3a 0 72%, #4b5320 0 86%, #a08c5b 0)',
};
export const PATTERNS: readonly string[] = ['Solid', 'Striped', 'Plaid', 'Graphic', 'Other'];

export const FITS: readonly string[] = ['Tight', 'Skinny', 'Slim', 'Regular', 'Straight', 'Relaxed', 'Boxy', 'Baggy', 'Wide leg', 'Flared'];
export const SLEEVES: readonly string[] = ['Sleeveless', 'Short sleeve', 'Long sleeve'];
const TOP_FITS = ['Tight', 'Slim', 'Regular', 'Relaxed', 'Boxy', 'Baggy'];
const BOTTOM_FITS = ['Skinny', 'Slim', 'Straight', 'Relaxed', 'Baggy', 'Wide leg', 'Flared'];

// How something fits the owner, and where it does not. This is about their body, and separate from the cut of the piece, which is "fit".
export const FITS_ME: readonly string[] = ['Too small', 'Just right', 'Too big'];
export const SPOTS: readonly string[] = ['Shoulders', 'Chest', 'Waist', 'Hips', 'Sleeves', 'Length'];
const TOP_SPOTS = ['Shoulders', 'Chest', 'Waist', 'Sleeves', 'Length'];
const BOTTOM_SPOTS = ['Waist', 'Hips', 'Length'];

export const FIELDS = ['name', 'type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'size', 'fits', 'spots', 'material'] as const;
export type Field = (typeof FIELDS)[number];
export type Details = Record<Field, string | null>;
export const CHOICES: Partial<Record<Field, readonly string[]>> = { type: TYPES, fit: FITS, sleeves: SLEEVES, color: Object.keys(COLORS), pattern: PATTERNS, fits: FITS_ME, spots: SPOTS };

// An item can have several colors, the main one first. They are kept in one field, as "Navy, White".
export const splitColors = (color: string | null | undefined) => (color ? color.split(', ') : []);
export const joinColors = (colors: string[]) => colors.join(', ') || null;
export const MOST_COLORS = 6;
export function allowed(field: Field, value: string) {
  const choices = CHOICES[field];
  if (!choices) return value.length <= TEXT_LIMIT;
  if (field !== 'color' && field !== 'spots') return choices.includes(value);
  const colors = splitColors(value);
  return colors.length <= MOST_COLORS && new Set(colors).size === colors.length && colors.every((c) => choices.includes(c));
}
// "Navy", "Navy and white", "Navy, white, and red".
export function sayColors(color: string | null | undefined) {
  const all = splitColors(color).map((c, i) => (i ? c.toLowerCase() : c));
  return all.length > 2 ? `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}` : all.join(' and ');
}

export const groupOfType = (type: string | null | undefined) =>
  (Object.keys(GROUPS) as Group[]).find((g) => (GROUPS[g] as readonly string[]).includes(type ?? ''));
// "Too big: shoulders and sleeves".
export function sayFit(d: { fits?: string | null; spots?: string | null }) {
  return d.fits ? `${d.fits}${d.spots ? `: ${sayColors(d.spots).toLowerCase()}` : ''}` : '';
}
// These depend on the type. An empty list means the field does not apply, such as the fit of a bag.
export const BY_TYPE = ['fit', 'sleeves', 'fits', 'spots'] as const;
export type ByType = (typeof BY_TYPE)[number];
const byType = (field: Field): field is ByType => (BY_TYPE as readonly Field[]).includes(field);
export function choicesFor(field: ByType, type: string | null | undefined): readonly string[] {
  const group = groupOfType(type);
  if (field === 'fits') return (group && !['Accessories', 'Other'].includes(group)) || type === 'Hat' || type === 'Belt' ? FITS_ME : [];
  if (field === 'spots') return group === 'Bottoms' ? BOTTOM_SPOTS : group === 'Tops' || group === 'Layers' ? TOP_SPOTS : [];
  if (field === 'sleeves') return group === 'Tops' ? SLEEVES : [];
  return group === 'Bottoms' ? BOTTOM_FITS : group === 'Tops' || group === 'Layers' ? TOP_FITS : [];
}
export const applies = (field: Field, type: string | null | undefined) => !byType(field) || choicesFor(field, type).length > 0;
// Until a type is known, any fit could still be right.
export const suits = (field: Field, value: string, type: string | null | undefined) =>
  !byType(field) || !type || value.split(', ').every((v) => choicesFor(field, type).includes(v));

// What Claude may suggest. From a garment, its best judgment. From a label, only what is printed on it.
export const FROM_GARMENT = ['type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'material', 'name'] as const;
export const FROM_LABEL = ['brand', 'size', 'material'] as const;
export const SUGGESTED = ['name', 'type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'size', 'material'] as const;
export type Suggestion = Record<(typeof SUGGESTED)[number], string | null>;
export const TEXT_LIMIT = 80;
