import { useEffect, useRef, useState } from 'react';
import { SUGGESTED, sayColors, splitColors } from '../../shared/lists';
import type { Suggestion } from '../../shared/lists';
import { ApiError, api, isSignedIn, loadFull } from './api';
import type { Closet, Item, Photo, Shown } from './api';
import { fit } from './cutout';

// Big enough to show a pattern, a fabric's texture, or small print, and small enough to cost almost nothing.
const SIDE = { garment: 1120, open: 1120, label: 1400 };
const AT_ONCE = 3;

export const waitingForReview = (closet: Closet) => closet.items.filter((i) => !i.type && !i.archived);

// Offered for blank details. For one that is filled in, only what adds to it: more colors, or a label's exact fabric or brand.
export function suggestedFor(item: Item): Partial<Suggestion> {
  return Object.fromEntries(SUGGESTED.filter((f) => {
    const now = item[f];
    const next = item.suggestion?.[f];
    if (!next || next === now) return false;
    if (!now) return true;
    if (f === 'color') {
      const more = splitColors(next);
      return more.length > splitColors(now).length && splitColors(now).every((c) => more.includes(c));
    }
    if (f === 'material') return /\d/.test(next) && !/\d/.test(now);
    return f === 'brand' && item.guess?.brand === now;
  }).map((f) => [f, item.suggestion![f]]));
}
// For drawing outfits. An item waiting for review has no type yet, so Claude's suggestion stands in, without being saved.
export const likelyType = (item: Item) => item.type ?? item.suggestion?.type ?? null;
// Items already in the closet that Claude has something new to say about, since they were last changed by hand.
export const withSuggestions = (closet: Closet) => closet.items.filter((i) => i.type && !i.archived && i.news && Object.keys(suggestedFor(i)).length > 0);

// Accepts what is offered for these items. Gives back a way to undo it.
export async function acceptSuggestions(items: Item[]) {
  // Items with the same suggestions are saved together.
  const groups = new Map<string, string[]>();
  for (const i of items) {
    const set = suggestedFor(i);
    const before = Object.fromEntries(Object.keys(set).map((f) => [f, i[f as keyof Suggestion] ?? null]));
    const key = JSON.stringify([set, before]);
    groups.set(key, [...(groups.get(key) ?? []), i.id]);
  }
  const all = [...groups].map(([key, itemIds]) => ({ itemIds, set: JSON.parse(key)[0], before: JSON.parse(key)[1] }));
  await Promise.all(all.map(({ itemIds, set, before }) => api('/items/details', { itemIds, set, onlyBlank: true, over: before })));
  return () => Promise.all(all.map(({ itemIds, before }) => api('/items/details', { itemIds, set: before })));
}

// "Navy boxy shirt, short sleeve, striped". Every suggested detail is shown, so nothing is accepted unseen.
export function inWords({ type, fit, sleeves, color, pattern, brand, size, material }: Partial<Suggestion>) {
  const lower = (s?: string | null) => (s === 'T-shirt' ? s : s?.toLowerCase());
  const said = [
    [sayColors(color), fit, type].filter(Boolean).map((w, i) => (i ? lower(w) : w)).join(' ') + (fit && !type ? ' fit' : ''),
    lower(sleeves), pattern === 'Other' ? 'other pattern' : lower(pattern), /\d/.test(material ?? '') ? material : lower(material), brand, size && `size ${size}`,
  ].filter(Boolean).join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}

// A small temporary copy on plain gray, because a cutout's saved colors do not show its shape. The saved photo is not touched.
export async function smallCopy(photo: Shown & { kind?: Photo['kind'] }) {
  const { color, mask } = await loadFull(photo);
  const urls = [color, mask].map((b) => b && URL.createObjectURL(b));
  const open = async (url: string) => { const img = new Image(); img.src = url; await img.decode(); return img; };
  const canvas = document.createElement('canvas');
  try {
    const [c, m] = await Promise.all(urls.map((u) => u && open(u)));
    const { width, height } = fit((c as HTMLImageElement).naturalWidth, (c as HTMLImageElement).naturalHeight, SIDE[photo.kind ?? 'garment']);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    if (m) {
      ctx.drawImage(m, 0, 0, width, height);
      ctx.globalCompositeOperation = 'source-in';
    }
    ctx.drawImage(c as HTMLImageElement, 0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, 0, width, height);
    return canvas.toDataURL('image/jpeg', photo.kind === 'label' ? 0.85 : 0.8).split(',')[1];
  } finally {
    canvas.width = canvas.height = 0;
    urls.forEach((u) => u && URL.revokeObjectURL(u));
  }
}

export type Helper = { left: number; problem: string; retry: () => void };

// Asks once about each new item, and once about each label, after photos are uploaded. Stops at the first problem instead of repeating it.
export function useSuggestions(closet: Closet | null, setCloset: (f: (c: Closet | null) => Closet | null) => void, reload: () => Promise<void>, hold: boolean): Helper {
  const tried = useRef(new Set<string>());
  const working = useRef(false);
  const [left, setLeft] = useState(0);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!closet?.ai?.ready || hold || working.current || problem) return;
    const todo = closet.items.flatMap((i) => i.photos.filter((p) => i.toAsk?.includes(p.id)).map((photo) => ({ id: i.id, photo, key: `${photo.id} ${photo.kind}` })))
      .filter((x) => !tried.current.has(x.key));
    if (!todo.length) return;
    working.current = true;
    setLeft(todo.length);
    let stopped = '';
    const worker = async () => {
      for (let next = todo.shift(); next && !stopped; next = todo.shift()) {
        const { id, photo, key } = next;
        tried.current.add(key);
        try {
          const { suggestion } = await api<{ suggestion: Suggestion | null }>('/suggestions', { photoId: photo.id, image: await smallCopy(photo) });
          if (suggestion) setCloset((c) => c && { ...c, items: c.items.map((i) => (i.id === id ? { ...i, suggestion, toAsk: i.toAsk?.filter((p) => p !== photo.id) } : i)) });
        } catch (e) {
          // A photo that cannot be read, or no longer needs an answer, is skipped. Anything else would fail for every photo.
          if (e instanceof ApiError && e.status !== 400 && e.status !== 404) {
            tried.current.delete(key);
            stopped = e.message;
          }
        }
        setLeft((n) => Math.max(0, n - 1));
      }
    };
    void Promise.all(Array.from({ length: AT_ONCE }, worker)).then(async () => {
      if (stopped) setProblem(stopped);
      if (isSignedIn()) await reload();
      setLeft(0);
      working.current = false;
      // Anything added meanwhile is picked up now.
      setCloset((c) => c && { ...c });
    });
  }, [closet, hold, problem]);
  return { left, problem, retry: () => setProblem('') };
}
