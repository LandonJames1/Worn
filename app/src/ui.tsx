import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { loadFull, loadThumb } from './api';
import type { Item, Shown } from './api';
import type { Part } from './cutout';
import { COLORS, sayColors } from '../../shared/lists';

const ICONS = {
  plus: 'M12 4v16M4 12h16', x: 'm6 6 12 12M18 6 6 18', check: 'm5 12 5 5 9-10', right: 'm9 5 7 7-7 7', 
  closet: 'M9.5 6.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 10.5 2.8 17c-.8.6-.4 2 .7 2h17c1.1 0 1.5-1.4.7-2z',
  review: 'M4 6.5 5.5 8 8 5M4 12.5 5.5 14 8 11M4 18.5 5.5 20 8 17M12 6.5h8M12 12.5h8M12 18.5h8',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M9.5 13h5',
  settings: 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  stack: 'M6 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 4h10a2 2 0 0 1 2 2v10',
  outfits: 'M8 3 3 6l1.5 4L7 9v3h10V9l2.5 1L21 6l-5-3a4 4 0 0 1-8 0zM8 15v6M16 15v6M8 15h8M12 15v6',
  trips: 'M4 8h16v12H4zM9 8V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3M8.5 8v12M15.5 8v12',
  chat: 'M4 5h16v11.5h-9L6.5 20.5v-4H4z', send: 'M12 20V5M5.5 11.5 12 5l6.5 6.5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', photos: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM16 16l5 5', filter: 'M4 7h16M7 12h10M10 17h4',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6',
  down: 'M7 4h9.5l3 8a1.8 1.8 0 0 1-1.7 2.5H14l.8 4a1.8 1.8 0 0 1-3.4 1.1L7 13zM7 4H4v9h3',
  bag: 'M5 8h14l1 12H4zM8.5 8V7a3.5 3.5 0 0 1 7 0v1',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM14.5 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  save: 'M12 4v11M7 10.5l5 5 5-5M4 20h16', restore: 'M12 16V5M7 9.5l5-5 5 5M4 20h16',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
};
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

export const Swatch = ({ color }: { color: string }) => <span className="swatch" style={{ background: COLORS[color] }} />;
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
// Today and other days as the phone sees them, such as 2026-12-29.
export const today = () => new Date().toLocaleDateString('en-CA');
export const sayDay = (d: string) => (d === today() ? 'Today' : new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "Navy striped sweater", built only from what has been filled in.
function describe(item: Item) {
  const pattern = item.pattern && !['Solid', 'Other'].includes(item.pattern) ? item.pattern : null;
  const words = [sayColors(item.color), pattern, item.type ?? 'New item'].filter((w): w is string => !!w);
  return words.map((w, i) => (i ? (w === 'T-shirt' ? w : w.toLowerCase()) : w)).join(' ');
}
export const title = (item: Item) => item.name || describe(item);
export const mainPhoto = (item: Item) => item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];
// The photo that shows the piece worn open, if there is one besides the main photo.
export const openPhoto = (item: Item) => item.photos.find((p) => p.kind === 'open' && p.id !== mainPhoto(item).id);

// True once something is on the screen or close to it, so long pages only load what is needed.
export function useNear() {
  const [near, setNear] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); watch.disconnect(); } }, { root: box.current!.closest('.talk'), rootMargin: '800px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return [box, near] as const;
}

// Shows a photo whole. A cutout sits directly on whatever is behind it.
function Picture({ load, alt = '' }: { load: () => Promise<Part>; alt?: string }) {
  const [view, setView] = useState<{ color: string; mask: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [box, near] = useNear();
  useEffect(() => {
    if (!near) return;
    let gone = false;
    const urls: string[] = [];
    const ready = async (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const img = new Image();
      img.src = url;
      await img.decode();
      return url;
    };
    load().then(async (part) => {
      const [color, mask] = await Promise.all([ready(part.color), part.mask && ready(part.mask)]);
      if (gone) urls.forEach((u) => URL.revokeObjectURL(u));
      else setView({ color, mask });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [near]);
  const mask = view?.mask ? `url("${view.mask}") center / contain no-repeat` : undefined;
  return (
    <span className="picture" ref={box}>
      {view && <img src={view.color} alt={alt} draggable={false} style={mask ? { WebkitMask: mask, mask } : undefined} />}
      {failed && <span className="unavailable">Could not load</span>}
    </span>
  );
}
export const Thumb = ({ photo }: { photo: Shown }) => <Picture key={photo.id} load={() => loadThumb(photo)} />;
export const Full = ({ photo }: { photo: Shown }) => <Picture key={photo.id} load={() => loadFull(photo)} alt="Full size photo" />;

export function Tile({ item, picking, picked, onClick, lead, caption = true, note, noteName }: {
  item: Item; picking?: boolean; picked?: boolean; onClick: () => void; lead?: boolean; caption?: boolean; note?: string; noteName?: string | null;
}) {
  const facts = [item.name && item.type && describe(item), item.brand, item.size].filter(Boolean).join(', ');
  const n = item.photos.length;
  return (
    <button data-id={item.id} className={`tile${lead ? ' lead' : ''}`} aria-pressed={picking ? !!picked : undefined}
      aria-label={`${title(item)}, ${plural(n, 'photo')}${note || noteName ? `, suggested: ${[noteName, note].filter(Boolean).join(', ')}` : ''}`} onClick={onClick}>
      <span className="stage">
        <Thumb photo={mainPhoto(item)} />
        {picking && <span className="tick"><Icon name="check" /></span>}
        {n > 1 && <span className="count"><Icon name="stack" />{n}</span>}
      </span>
      {(note || noteName) && <span className="note">{noteName && <b>{noteName}</b>}{note && `${note}?`}</span>}
      {caption && <span className="caption"><b>{title(item)}</b>{facts && <span>{facts}</span>}</span>}
    </button>
  );
}

// One row of equal buttons, used on item, outfit, and trip pages.
export type Quick = { name: string; icon: IconName; run: () => void; danger?: boolean };
export const QuickRow = ({ actions, busy }: { actions: Quick[]; busy?: boolean }) => (
  <div className="quick">
    {actions.map((a) => <button key={a.name} className={a.danger ? 'danger' : ''} disabled={busy} onClick={a.run}><Icon name={a.icon} /><span>{a.name}</span></button>)}
  </div>
);

export function Sheet({ heading, close, children, foot }: { heading: string; close: () => void; children: ReactNode; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    document.documentElement.classList.add('locked');
    return () => { document.documentElement.classList.remove('locked'); d.close(); };
  }, []);
  return (
    <dialog ref={ref} aria-label={heading} onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === ref.current) close(); }}>
      <div className="sheet-top"><h2>{heading}</h2><button className="square" aria-label="Close" onClick={close}><Icon name="x" /></button></div>
      <div className="sheet-body">{children}</div>
      {foot && <div className="sheet-foot">{foot}</div>}
    </dialog>
  );
}
