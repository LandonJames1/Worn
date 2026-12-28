// The owner approved these lists on 2026-12-27.
export const GROUPS = {
  Tops: ['T-shirt', 'Shirt', 'Sweater', 'Hoodie'],
  Layers: ['Jacket', 'Coat', 'Blazer'],
  Bottoms: ['Jeans', 'Pants', 'Shorts'],
  Shoes: ['Shoes'],
  Accessories: ['Hat', 'Belt', 'Bag', 'Accessory'],
  Other: ['Other'],
} as const;
export type Group = keyof typeof GROUPS;
export const TYPES: readonly string[] = Object.values(GROUPS).flat();
export const COLORS: Readonly<Record<string, string>> = {
  White: '#ffffff', Black: '#111111', Gray: '#8f9193', Navy: '#25304a', Blue: '#4f7fc0', Green: '#5f7350', Brown: '#7a5230',
  Tan: '#c8ab80', Red: '#b3262e', Pink: '#e3a0b2', Purple: '#75559b', Orange: '#d97a2b', Yellow: '#e8c33f',
  Multicolor: 'conic-gradient(#b3262e, #e8c33f, #5f7350, #4f7fc0, #75559b, #b3262e)',
};
export const PATTERNS: readonly string[] = ['Solid', 'Striped', 'Plaid', 'Graphic', 'Other'];

export const FITS: readonly string[] = ['Tight', 'Skinny', 'Slim', 'Regular', 'Straight', 'Relaxed', 'Boxy', 'Baggy', 'Wide leg', 'Flared'];
export const SLEEVES: readonly string[] = ['Sleeveless', 'Short sleeve', 'Long sleeve'];
const TOP_FITS = ['Tight', 'Slim', 'Regular', 'Relaxed', 'Boxy', 'Baggy'];
const BOTTOM_FITS = ['Skinny', 'Slim', 'Straight', 'Relaxed', 'Baggy', 'Wide leg', 'Flared'];

export const FIELDS = ['name', 'type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'size', 'material'] as const;
export type Field = (typeof FIELDS)[number];
export type Details = Record<Field, string | null>;
export const CHOICES: Partial<Record<Field, readonly string[]>> = { type: TYPES, fit: FITS, sleeves: SLEEVES, color: Object.keys(COLORS), pattern: PATTERNS };

// An item can have several colors, the main one first. They are kept in one field, as "Navy, White".
export const splitColors = (color: string | null | undefined) => (color ? color.split(', ') : []);
export const joinColors = (colors: string[]) => colors.join(', ') || null;
export const MOST_COLORS = 6;
export function allowed(field: Field, value: string) {
  const choices = CHOICES[field];
  if (!choices) return value.length <= TEXT_LIMIT;
  if (field !== 'color') return choices.includes(value);
  const colors = splitColors(value);
  return colors.length <= MOST_COLORS && new Set(colors).size === colors.length && colors.every((c) => choices.includes(c));
}
// "Navy", "Navy and white", "Navy, white, and red". More than three is simply multicolor.
export function sayColors(color: string | null | undefined) {
  const all = splitColors(color).map((c, i) => (i ? c.toLowerCase() : c));
  if (all.length > 3) return 'Multicolor';
  return all.length === 3 ? `${all[0]}, ${all[1]}, and ${all[2]}` : all.join(' and ');
}

export const groupOfType = (type: string | null | undefined) =>
  (Object.keys(GROUPS) as Group[]).find((g) => (GROUPS[g] as readonly string[]).includes(type ?? ''));
// Fit and sleeves depend on the type. An empty list means the field does not apply, such as the fit of a bag.
export function choicesFor(field: 'fit' | 'sleeves', type: string | null | undefined): readonly string[] {
  const group = groupOfType(type);
  if (field === 'sleeves') return group === 'Tops' ? SLEEVES : [];
  return group === 'Bottoms' ? BOTTOM_FITS : group === 'Tops' || group === 'Layers' ? TOP_FITS : [];
}
export const applies = (field: Field, type: string | null | undefined) => (field !== 'fit' && field !== 'sleeves') || choicesFor(field, type).length > 0;
// Until a type is known, any fit could still be right.
export const suits = (field: Field, value: string, type: string | null | undefined) =>
  (field !== 'fit' && field !== 'sleeves') || !type || choicesFor(field, type).includes(value);

// What Claude may suggest. From a garment, its best judgment. From a label, only what is printed on it.
export const FROM_GARMENT = ['type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'material', 'name'] as const;
export const FROM_LABEL = ['brand', 'size', 'material'] as const;
export const SUGGESTED = ['name', 'type', 'fit', 'sleeves', 'color', 'pattern', 'brand', 'size', 'material'] as const;
export type Suggestion = Record<(typeof SUGGESTED)[number], string | null>;
export const TEXT_LIMIT = 80;
