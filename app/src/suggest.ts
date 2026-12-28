import { useEffect, useRef, useState } from 'react';
import { SUGGESTED } from '../../shared/lists';
import type { Suggestion } from '../../shared/lists';
import { ApiError, api, isSignedIn, loadThumb } from './api';
import type { Closet, Item } from './api';
import { fit } from './cutout';
import { mainPhoto } from './ui';

const SIDE = 560; // Big enough to tell a color and a pattern, and small enough to cost almost nothing.
const AT_ONCE = 3;

export const waitingForReview = (closet: Closet) => closet.items.filter((i) => !i.type && !i.archived);

// Suggestions are only offered for details that are still blank.
export function suggestedFor(item: Item): Partial<Suggestion> {
  return Object.fromEntries(SUGGESTED.filter((f) => !item[f] && item.suggestion?.[f]).map((f) => [f, item.suggestion![f]]));
}
// "Navy shirt, striped". Every suggested detail is shown, so nothing is accepted unseen.
export function inWords({ type, color, pattern }: Partial<Suggestion>) {
  const kind = [color, color && type && type !== 'T-shirt' ? type.toLowerCase() : type].filter(Boolean).join(' ');
  const look = pattern === 'Other' ? 'other pattern' : pattern?.toLowerCase();
  return [kind, look].filter(Boolean).join(', ');
}

// A small temporary copy on plain gray, because a cutout's saved colors do not show its shape. The saved photo is not touched.
async function smallCopy(item: Item) {
  const { color, mask } = await loadThumb(mainPhoto(item));
  const urls = [color, mask].map((b) => b && URL.createObjectURL(b));
  const open = async (url: string) => { const img = new Image(); img.src = url; await img.decode(); return img; };
  const canvas = document.createElement('canvas');
  try {
    const [c, m] = await Promise.all(urls.map((u) => u && open(u)));
    const { width, height } = fit((c as HTMLImageElement).naturalWidth, (c as HTMLImageElement).naturalHeight, SIDE);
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
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  } finally {
    canvas.width = canvas.height = 0;
    urls.forEach((u) => u && URL.revokeObjectURL(u));
  }
}

export type Helper = { left: number; problem: string; retry: () => void };

// Asks about each new item once, after its photos are uploaded. Stops at the first problem instead of repeating it.
export function useSuggestions(closet: Closet | null, setCloset: (f: (c: Closet | null) => Closet | null) => void, reload: () => Promise<void>, hold: boolean): Helper {
  const tried = useRef(new Set<string>());
  const working = useRef(false);
  const [left, setLeft] = useState(0);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!closet?.ai?.ready || hold || working.current || problem) return;
    const todo = waitingForReview(closet).filter((i) => !i.suggestion && !tried.current.has(i.mainPhotoId));
    if (!todo.length) return;
    working.current = true;
    setLeft(todo.length);
    let stopped = '';
    const worker = async () => {
      for (let item = todo.shift(); item && !stopped; item = todo.shift()) {
        const { id, mainPhotoId } = item;
        tried.current.add(mainPhotoId);
        try {
          const { suggestion } = await api<{ suggestion: Suggestion | null }>('/suggestions', { photoId: mainPhotoId, image: await smallCopy(item) });
          if (suggestion) setCloset((c) => c && { ...c, items: c.items.map((i) => (i.id === id ? { ...i, suggestion } : i)) });
        } catch (e) {
          // A photo that cannot be read, or no longer needs an answer, is skipped. Anything else would fail for every photo.
          if (e instanceof ApiError && e.status !== 400 && e.status !== 404) {
            tried.current.delete(mainPhotoId);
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
