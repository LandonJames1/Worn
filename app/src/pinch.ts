import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// Pinch to change how many items fit in a row, like the Photos app on iPhone.
const KEY = `worn-columns:${import.meta.env.BASE_URL}`;
export const COLUMNS = [2, 3, 4, 5, 6];
const clamp = (n: number) => Math.min(6, Math.max(2, n));
export const savedColumns = () => clamp(Number(localStorage.getItem(KEY)) || 4);
export const saveColumns = (n: number) => localStorage.setItem(KEY, String(n));

const tiles = () => [...document.querySelectorAll<HTMLElement>('main .tile[data-id]')];

export function usePinch() {
  const [cols, setCols] = useState(savedColumns);
  const now = useRef(cols);
  // Where each visible item was before the change, and the one under the fingers, which should stay put.
  const before = useRef<{ places: Map<string, DOMRect>; held?: string } | null>(null);

  useEffect(() => {
    const step = (by: number, x: number, y: number) => {
      const next = clamp(now.current + by);
      if (next === now.current) return;
      const places = new Map<string, DOMRect>();
      let held: string | undefined;
      let nearest = Infinity;
      for (const t of tiles()) {
        const r = t.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) continue;
        places.set(t.dataset.id!, r);
        const away = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        if (away < nearest) { nearest = away; held = t.dataset.id; }
      }
      before.current = { places, held };
      now.current = next;
      saveColumns(next);
      setCols(next);
    };
    const blocked = () => !!document.querySelector('dialog[open], .zoom');

    let start = 0;
    const spread = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const down = (e: TouchEvent) => { start = e.touches.length === 2 && !blocked() ? spread(e) : 0; };
    const move = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const ratio = spread(e) / start;
      if (ratio < 1.25 && ratio > 0.8) return;
      start = spread(e);
      step(ratio > 1 ? -1 : 1, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
    };
    const up = () => { start = 0; };

    // On a computer: pinching a trackpad, or scrolling with Control held.
    let turned = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || blocked()) return;
      e.preventDefault();
      turned += e.deltaY;
      if (Math.abs(turned) < 40) return;
      step(turned > 0 ? 1 : -1, e.clientX, e.clientY);
      turned = 0;
    };
    // Safari on a Mac reports trackpad pinches its own way. iPhones send this too, but touches already cover them.
    let base = 1;
    const gesture = (e: Event) => {
      if (navigator.maxTouchPoints > 0 || blocked()) return;
      e.preventDefault();
      const { scale, clientX, clientY } = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === 'gesturestart') { base = scale; return; }
      const ratio = scale / base;
      if (ratio < 1.25 && ratio > 0.8) return;
      base = scale;
      step(ratio > 1 ? -1 : 1, clientX, clientY);
    };
    const stop = new AbortController();
    const live = { passive: false, signal: stop.signal };
    document.addEventListener('touchstart', down, live);
    document.addEventListener('touchmove', move, live);
    document.addEventListener('touchend', up, live);
    document.addEventListener('touchcancel', up, live);
    document.addEventListener('wheel', wheel, live);
    document.addEventListener('gesturestart', gesture, live);
    document.addEventListener('gesturechange', gesture, live);
    return () => stop.abort();
  }, []);

  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was) return;
    const all = tiles();
    const held = all.find((t) => t.dataset.id === was.held);
    if (held) scrollBy(0, held.getBoundingClientRect().top - was.places.get(was.held!)!.top);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const t of all) {
      const r = t.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      const from = was.places.get(t.dataset.id!);
      t.animate(from
        ? [{ transformOrigin: '0 0', transform: `translate(${from.left - r.left}px, ${from.top - r.top}px) scale(${from.width / r.width})` }, { transformOrigin: '0 0', transform: 'none' }]
        : [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }, [cols]);
  return cols;
}
