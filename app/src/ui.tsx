import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { loadFull, loadThumb } from './api';
import type { Item, Version } from './api';
import type { Part } from './cutout';
import { COLORS } from '../../shared/lists';

const ICONS = {
  plus: 'M12 4v16M4 12h16', x: 'm6 6 12 12M18 6 6 18', check: 'm5 12 5 5 9-10', 
  closet: 'M9.5 6.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 10.5 2.8 17c-.8.6-.4 2 .7 2h17c1.1 0 1.5-1.4.7-2z',
  review: 'M4 6.5 5.5 8 8 5M4 12.5 5.5 14 8 11M4 18.5 5.5 20 8 17M12 6.5h8M12 12.5h8M12 18.5h8',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M9.5 13h5',
  settings: 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  stack: 'M6 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 4h10a2 2 0 0 1 2 2v10',
  search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM16 16l5 5', filter: 'M4 7h16M7 12h10M10 17h4',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

export const Swatch = ({ color }: { color: string }) => <span className="swatch" style={{ background: COLORS[color] }} />;
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "Navy striped sweater", built only from what has been filled in.
function describe(item: Item) {
  const pattern = item.pattern && !['Solid', 'Other'].includes(item.pattern) ? item.pattern : null;
  const words = [item.color, pattern, item.type ?? 'New item'].filter((w): w is string => !!w);
  return words.map((w, i) => (i ? (w === 'T-shirt' ? w : w.toLowerCase()) : w)).join(' ');
}
export const title = (item: Item) => item.name || describe(item);
export const mainPhoto = (item: Item) => item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];

// Shows a photo whole. A cutout sits directly on whatever is behind it.
function Picture({ load, alt = '' }: { load: () => Promise<Part>; alt?: string }) {
  const [view, setView] = useState<{ color: string; mask: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); watch.disconnect(); } }, { rootMargin: '800px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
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
export const Thumb = ({ photo }: { photo: Version }) => <Picture key={photo.id} load={() => loadThumb(photo)} />;
export const Full = ({ photo }: { photo: Version }) => <Picture key={photo.id} load={() => loadFull(photo)} alt="Full size photo" />;

export function Tile({ item, picking, picked, onClick, lead, caption = true }: {
  item: Item; picking?: boolean; picked?: boolean; onClick: () => void; lead?: boolean; caption?: boolean;
}) {
  const facts = [item.name && item.type && describe(item), item.brand, item.size].filter(Boolean).join(', ');
  const n = item.photos.length;
  return (
    <button className={`tile${lead ? ' lead' : ''}`} aria-pressed={picking ? !!picked : undefined}
      aria-label={`${title(item)}, ${plural(n, 'photo')}`} onClick={onClick}>
      <span className="stage">
        <Thumb photo={mainPhoto(item)} />
        {picking && <span className="tick"><Icon name="check" /></span>}
        {n > 1 && <span className="count"><Icon name="stack" />{n}</span>}
      </span>
      {caption && <span className="caption"><b>{title(item)}</b>{facts && <span>{facts}</span>}</span>}
    </button>
  );
}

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
