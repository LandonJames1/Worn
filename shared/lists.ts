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

export const FIELDS = ['name', 'type', 'color', 'pattern', 'brand', 'size', 'material'] as const;
export type Field = (typeof FIELDS)[number];
export type Details = Record<Field, string | null>;
export const CHOICES: Partial<Record<Field, readonly string[]>> = { type: TYPES, color: Object.keys(COLORS), pattern: PATTERNS };
// What Claude may suggest from a photo. Never material: that comes only from a label or the owner.
export const SUGGESTED = ['type', 'color', 'pattern'] as const;
export type Suggestion = Record<(typeof SUGGESTED)[number], string | null>;
export const TEXT_LIMIT = 80;
