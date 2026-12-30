// What the owner says about themselves in My style. Everything is optional.
export const ABOUT = ['height', 'weight', 'build', 'tops', 'bottoms', 'shoes'] as const;
export const ABOUT_NAMES: Record<(typeof ABOUT)[number], string> = {
  height: 'Height', weight: 'Weight', build: 'Build', tops: 'Top size', bottoms: 'Pants size', shoes: 'Shoe size',
};
// Around the body or along it, in inches, such as "40 in". Size charts go by these.
export const MEASURES = ['chest', 'waist', 'hips', 'inseam'] as const;
export type Measure = (typeof MEASURES)[number];
export const STYLE = [...ABOUT, ...MEASURES, 'preferences'] as const;
export type Style = Record<(typeof STYLE)[number], string | null>;
export const NO_STYLE: Style = { height: null, weight: null, build: null, tops: null, bottoms: null, shoes: null, chest: null, waist: null, hips: null, inseam: null, preferences: null };

export const MOST_PREFERENCES = 4000;
export const MOST_NOTE = 300;
// Photos of outfits the owner likes. A limit keeps the cost of a chat down.
export const MOST_LOOKS = 60;
export const MOST_GROUPS = 10; // for one photo
export const MOST_GROUP_NAME = 40;
export const sameGroup = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const LOOK_SHEET = { across: 3, down: 2 };
export const LOOKS_PER_SHEET = LOOK_SHEET.across * LOOK_SHEET.down;
