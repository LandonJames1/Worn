import { COLORS } from '../../shared/lists';
import type { Unowned } from '../../shared/plans';

// Simple drawings of clothes the owner does not own yet, so an outfit idea can be shown in one picture.
// Each is only as wide and tall as the garment. The dashed edge sets it apart from a real photo.
type Drawing = { box: [width: number, height: number]; shape: string; lines?: string; dots?: [number, number][] };
const short = (hem: number) => `M48 3Q62 11 76 3L95 10L118 40L102 52L93 41V${hem}H31V41L22 52L6 40L29 10Z`;
const long = (hem: number) => `M48 3Q62 11 76 3L94 9Q105 14 108 28L121 96L106 101L93 46V${hem}H31V46L18 101L3 96L16 28Q19 14 30 9Z`;
// Worn open at the neck, so what is under it shows.
const layer = (hem: number, deep: number) => long(hem).replace('Q62 11 76 3', `L62 ${deep}L76 3`);
const bare = (hem: number) => `M44 3Q62 30 80 3L88 6Q86 28 95 40V${hem}H29V40Q38 28 36 6Z`;
const collar = 'M48 3L62 20L76 3M62 20';
const buttons = (from: number, to: number): [number, number][] => Array.from({ length: 5 }, (_, i) => [62, from + i * (to - from) / 4]);

function drawing({ type, sleeves }: Pick<Unowned, 'type' | 'sleeves'>): Drawing {
  const top = (hem: number, usual: string) => ({ Sleeveless: bare, 'Short sleeve': short, 'Long sleeve': long }[sleeves ?? usual] ?? long)(hem);
  switch (type) {
    case 'T-shirt': return { box: [124, 112], shape: top(108, 'Short sleeve'), lines: 'M46 5Q62 20 78 5' };
    case 'Shirt': return { box: [124, 118], shape: top(114, 'Long sleeve'), lines: `${collar}V114`, dots: buttons(32, 100) };
    case 'Sweater': return { box: [124, 112], shape: top(108, 'Long sleeve'), lines: 'M45 6Q62 21 79 6M31 99H93' };
    case 'Hoodie': return { box: [124, 132], shape: 'M46 25Q44 3 62 3Q80 3 78 25L94 29Q105 34 108 48L121 114L106 119L93 66V128H31V66L18 119L3 114L16 48Q19 34 30 29Z', lines: 'M46 25Q62 48 78 25M44 118L50 94H74L80 118M56 38V54M68 38V54' };
    case 'Jacket': return { box: [124, 114], shape: layer(110, 44), lines: 'M48 3L41 17L52 24M76 3L83 17L72 24M62 44V110M31 100H93M39 72H52M72 72H85' };
    case 'Blazer': return { box: [124, 122], shape: layer(118, 66), lines: 'M48 3L38 25L46 30L62 66L78 30L86 25L76 3M62 66V118M37 86H52M72 86H87', dots: [[66, 74], [66, 86]] };
    case 'Coat': return { box: [124, 160], shape: layer(156, 60), lines: 'M48 3L36 28L62 60L88 28L76 3M62 60V156M37 102H51M73 102H87', dots: [[67, 72], [67, 92], [67, 112]] };
    case 'Jeans': case 'Pants': return { box: [92, 158], shape: 'M14 3H78L88 155H56L46 50L36 155H4Z', lines: `M13 12H79M46 12V50M${type === 'Jeans' ? '16 14Q28 28 14 32M76 14Q64 28 78 32' : '27 16L22 40M65 16L70 40'}` };
    case 'Shorts': return { box: [96, 72], shape: 'M16 3H80L92 68H55L48 42L41 68H4Z', lines: 'M15 12H81M48 12V42' };
    case 'Shoes': return { box: [96, 100], shape: 'M7 88Q3 60 8 32Q10 4 25 4Q40 4 42 32Q46 60 42 88Q39 97 25 97Q10 97 7 88ZM54 88Q50 60 54 32Q56 4 71 4Q86 4 88 32Q93 60 89 88Q86 97 71 97Q57 97 54 88Z', lines: 'M14 14Q25 40 36 14M60 14Q71 40 82 14M16 40H34M16 50H34M62 40H80M62 50H80M10 78Q25 70 40 78M56 78Q71 70 86 78' };
    case 'Hat': return { box: [108, 62], shape: 'M27 38L33 10Q54 -2 75 10L81 38Q105 41 105 48Q104 59 54 59Q4 59 3 48Q3 41 27 38Z', lines: 'M27 38Q54 48 81 38' };
    case 'Tie': return { box: [32, 134], shape: 'M7 3H25L21 21L29 112L16 131L3 112L11 21Z', lines: 'M11 21H21' };
    case 'Belt': return { box: [104, 104], shape: 'M52 4A48 48 0 1 1 51.9 4ZM52 20A32 32 0 1 0 52.1 20Z', lines: 'M41 82H63V101H41Z' };
    case 'Bag': return { box: [104, 104], shape: 'M12 38H30Q30 4 52 4Q74 4 74 38H92L100 100H4ZM39 38H65Q65 13 52 13Q39 13 39 38Z', lines: 'M10 54H94' };
    default: return { box: [84, 84], shape: 'M42 4L80 42L42 80L4 42Z' };
  }
}

const CAMO = '<pattern id="c" width="46" height="40" patternUnits="userSpaceOnUse"><rect width="46" height="40" fill="#5b6236"/><path d="M4 6Q16 0 20 10T8 18ZM28 22Q42 18 42 30T26 34Z" fill="#a08c5b"/><path d="M26 4Q38 2 38 12T24 14ZM4 26Q14 22 18 32T4 36Z" fill="#2f3320"/></pattern>';
const pictures = new Map<string, { url: string; width: number; height: number }>();
export function drawn(piece: Pick<Unowned, 'type' | 'color' | 'sleeves'>) {
  const key = [piece.type, piece.color, piece.sleeves].join();
  let made = pictures.get(key);
  if (!made) {
    const { box: [w, h], shape, lines, dots = [] } = drawing(piece);
    const camo = piece.color === 'Camo';
    const fill = camo ? 'url(#c)' : COLORS[piece.color] ?? COLORS.Gray;
    const [r, g, b] = camo ? [90, 90, 50] : [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
    const edge = r * .3 + g * .59 + b * .11 > 110 ? '#1a1a1a' : '#ffffff';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 3}" height="${h * 3}">${camo ? `<defs>${CAMO}</defs>` : ''}`
      + `<g stroke="${edge}" stroke-linejoin="round" stroke-linecap="round"><path d="${shape}" fill="${fill}" fill-rule="evenodd" stroke-width="1.5" stroke-dasharray="4 4"/>`
      + `${lines ? `<path d="${lines}" fill="none" stroke-width="1.1" opacity=".55"/>` : ''}</g>${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${edge}" opacity=".6"/>`).join('')}</svg>`;
    made = { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, width: w * 3, height: h * 3 };
    pictures.set(key, made);
  }
  return made;
}
