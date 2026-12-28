import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { loadFull, loadThumb } from './api';
import type { Item, Photo } from './api';
import type { Part } from './cutout';

const ICONS = {
  plus: 'M12 4v16M4 12h16', x: 'm6 6 12 12M18 6 6 18', check: 'm5 12 5 5 9-10', left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7',
  stack: 'M6 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 4h10a2 2 0 0 1 2 2v10',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "Navy striped sweater", built only from what has been filled in.
export function title(item: Item) {
  const pattern = item.pattern && !['Solid', 'Other'].includes(item.pattern) ? item.pattern : null;
  const words = [item.color, pattern, item.type ?? 'New item'].filter((w): w is string => !!w);
  return words.map((w, i) => (i ? (w === 'T-shirt' ? w : w.toLowerCase()) : w)).join(' ');
}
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
export const Thumb = ({ photo }: { photo: Photo }) => <Picture key={photo.id} load={() => loadThumb(photo)} />;
export const Full = ({ id }: { id: string }) => <Picture key={id} load={() => loadFull(id)} alt="Full size photo" />;

export function Tile({ item, picking, picked, onClick, lead, caption = true }: {
  item: Item; picking?: boolean; picked?: boolean; onClick: () => void; lead?: boolean; caption?: boolean;
}) {
  const facts = [item.brand, item.size].filter(Boolean).join(', ');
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
