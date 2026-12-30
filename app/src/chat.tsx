import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MOST_CHARS, MOST_PHOTOS, MOST_SHEETS, PER_SHEET, SHEET } from '../../shared/chat';
import type { ChatAnswer, ChatBuy, ChatCard, ChatFit, ChatMessage, ChatTrip } from '../../shared/chat';
import type { Product } from '../../shared/shop';
import type { Unowned } from '../../shared/plans';
import { sayFit } from '../../shared/lists';
import { LOOKS_PER_SHEET, LOOK_SHEET } from '../../shared/style';
import type { Style } from '../../shared/style';
import { api, loadThumb, savedPlace } from './api';
import type { Closet, Shown } from './api';
import type { Shared } from './closet';
import { fit, forClaude } from './cutout';
import { Drawn, WornPicture } from './figure';
import { ToGet, findPiece, saveIdea } from './ideas';
import { covered, TOUCH } from './keyboard';
import { TODAY, asWorn, find, woreToday } from './outfits';
import { suggestedFor } from './suggest';
import { dates } from './trips';
import { Why, saveDislike } from './dislikes';
import { saveWish } from './wishes';
import { Icon, Thumb, Tile, mainPhoto, message, title } from './ui';

type Cell = { across: number; width: number; height: number; label: (i: number) => string };
const LABEL = 28;
const PIECE = { across: SHEET.across, width: 224, height: 280 };
const LOOK = { across: LOOK_SHEET.across, width: 373, height: 560 };

// Draws photos in a labeled grid on plain gray, each one whole. Only Claude sees this. The saved photos are not touched.
async function drawSheet(photos: (Shown | undefined)[], { across, width, height, label }: Cell) {
  const canvas = document.createElement('canvas');
  canvas.width = width * across;
  canvas.height = height * Math.ceil(photos.length / across);
  const cell = document.createElement('canvas');
  cell.width = width - 12;
  cell.height = height - LABEL - 8;
  const urls: string[] = [];
  const open = async (blob: Blob) => {
    const img = new Image();
    urls.push(img.src = URL.createObjectURL(blob));
    await img.decode();
    return img;
  };
  try {
    const ctx = canvas.getContext('2d')!;
    const one = cell.getContext('2d')!;
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // A photo that cannot be loaded leaves its place empty. Claude still has its details.
    const loaded = await Promise.all(photos.map(async (photo) => {
      if (!photo) return null;
      try {
        const { color, mask } = await loadThumb(photo);
        return { color: await open(color), mask: mask && await open(mask) };
      } catch { return null; }
    }));
    loaded.forEach((photo, i) => {
      const [x, y] = [(i % across) * width, Math.floor(i / across) * height];
      ctx.fillStyle = '#000';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(label(i), x + 8, y + 23);
      if (!photo) return;
      const { naturalWidth: w, naturalHeight: h } = photo.color;
      const scale = Math.min(cell.width / w, cell.height / h);
      const size = fit(w, h, Math.max(w, h) * scale);
      const [dx, dy] = [(cell.width - size.width) / 2, (cell.height - size.height) / 2];
      one.globalCompositeOperation = 'source-over';
      one.clearRect(0, 0, cell.width, cell.height);
      if (photo.mask) {
        one.drawImage(photo.mask, dx, dy, size.width, size.height);
        one.globalCompositeOperation = 'source-in';
      }
      one.drawImage(photo.color, dx, dy, size.width, size.height);
      ctx.drawImage(cell, x + 6, y + LABEL + 4);
    });
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  } finally {
    canvas.width = canvas.height = cell.width = cell.height = 0;
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}

type Card = ChatCard & { savedId?: string };
// ids are chosen once per answer, so saving a trip again after a failure never makes a second copy.
type Message = { role: 'user'; text: string; photo?: string | null; itemIds?: string[] } | { role: 'assistant'; text: string; cards: Card[]; trip: (ChatTrip & { newId: string; savedId?: string }) | null; ids: string[]; remember: string | null; remembered?: boolean; buy: (ChatBuy & { found?: Product[]; newId: string })[]; fits: ChatFit[] };
type State = { messages: Message[]; draft: string; photo: string | null; busy: boolean; error: string };
const EMPTY: State = { messages: [], draft: '', photo: null, busy: false, error: '' };

// An update of the app would end the chat, so it waits.
let open = false;
export const chatOpen = () => open;

// The chat lasts while the app is open, also while looking at other pages. It is not saved anywhere.
export function useChat(closet: Closet | null, update: Shared['update']) {
  const [state, setState] = useState(EMPTY);
  // The number each piece has in this chat. New clothes go last, so earlier numbers keep their meaning.
  const order = useRef<string[]>([]);
  const drawn = useRef(new Map<string, string>());
  const run = useRef(0);
  const place = useRef(0);
  useEffect(() => { open = state.messages.length > 0 || !!state.photo; }, [state.messages, state.photo]);
  const change = (next: Partial<State>) => setState((s) => ({ ...s, ...next }));

  const ask = async (messages: Message[]) => {
    const mine = ++run.current;
    change({ messages, busy: true, error: '' });
    try {
      const items = closet!.items.filter((i) => !i.archived);
      order.current = [...order.current, ...items.map((i) => i.id).filter((id) => !order.current.includes(id))].slice(0, MOST_SHEETS * PER_SHEET);
      const looks = closet!.looks;
      const sheets: string[] = [];
      const lookSheets: string[] = [];
      const drawOnce = async (key: string, on: (Shown | undefined)[], cell: Cell) => {
        const sheet = drawn.current.get(key) ?? await drawSheet(on, cell);
        drawn.current.set(key, sheet);
        return sheet;
      };
      // One at a time, because iPhones allow little memory for drawing.
      for (let from = 0; from < order.current.length; from += PER_SHEET) {
        const on = order.current.slice(from, from + PER_SHEET).map((id) => items.find((i) => i.id === id));
        sheets.push(await drawOnce(`${from} ${on.map((i) => i?.mainPhotoId ?? '').join()}`, on.map((i) => i && mainPhoto(i)), { ...PIECE, label: (i) => String(from + i + 1) }));
      }
      for (let from = 0; from < looks.length; from += LOOKS_PER_SHEET) {
        const on = looks.slice(from, from + LOOKS_PER_SHEET);
        lookSheets.push(await drawOnce(`look ${from} ${on.map((l) => l.id).join()}`, on, { ...LOOK, label: (i) => `Look ${from + i + 1}` }));
      }
      const today = new Date();
      const shown = messages.filter((m) => m.role === 'user' && m.photo).slice(-MOST_PHOTOS);
      const sent = messages.map((m) => (m.role === 'user' && m.photo && !shown.includes(m) ? { ...m, photo: null } : m));
      const answer = await api<Partial<ChatAnswer> & { spent?: number; error?: string }>('/chat', {
        itemIds: order.current, sheets, messages: sent satisfies ChatMessage[], place: savedPlace(), lookIds: looks.map((l) => l.id), lookSheets,
        today: [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-'),
      });
      if (mine !== run.current) return;
      if (answer.spent !== undefined) update((c) => (c.ai ? { ...c, ai: { ...c.ai, spent: answer.spent! } } : c));
      if (answer.error || !answer.cards) throw new Error(answer.error ?? 'Claude did not finish its answer. Try again.');
      const { text = '', trip = null, remember = null, buy = [], fits = [] } = answer;
      const cards = answer.cards.map((c) => ({ ...c, unowned: c.unowned ?? [] }));
      change({ messages: [...messages, { role: 'assistant', text, cards, trip: trip && { ...trip, newId: crypto.randomUUID() }, ids: cards.map(() => crypto.randomUUID()), remember, buy: buy.map((b) => ({ ...b, newId: crypto.randomUUID() })), fits }], busy: false });
    } catch (e) {
      if (mine === run.current) change({ busy: false, error: message(e) });
    }
  };
  // A question that failed is replaced by the new one, so questions and answers always alternate.
  const before = state.messages.at(-1)?.role === 'user' ? state.messages.slice(0, -1) : state.messages;
  return {
    ...state,
    write: (draft: string) => change({ draft }),
    attach: (photo: string | null) => change({ photo }),
    // Asks from a button instead of the box. What is typed in the box stays.
    start: (text: string, about: { itemIds?: string[]; photo?: string } = {}) => {
      if (state.busy) return false;
      // The chat opens at its end, where the new question is.
      place.current = 1e9;
      void ask([...before, { role: 'user', text, ...about }]);
      return true;
    },
    send: () => {
      const text = state.draft.trim() || (state.photo ? 'Should I buy this?' : '');
      if (!text || state.busy) return;
      // Puts the keyboard away, so the answer has the whole screen.
      if (TOUCH) (document.activeElement as HTMLElement | null)?.blur();
      change({ draft: '', photo: null });
      void ask([...before, { role: 'user', text, photo: state.photo }]);
    },
    retry: () => void ask(state.messages),
    saved: (at: number, card: number, savedId: string) => setState((s) => ({ ...s, messages: s.messages.map((m, i) => (
      i === at && m.role === 'assistant' ? { ...m, cards: m.cards.map((c, n) => (n === card ? { ...c, savedId } : c)) } : m)) })),
    savedTrip: (at: number, savedId: string) => setState((s) => ({ ...s, messages: s.messages.map((m, i) => (
      i === at && m.role === 'assistant' && m.trip ? { ...m, trip: { ...m.trip, savedId } } : m)) })),
    remembered: (at: number) => setState((s) => ({ ...s, messages: s.messages.map((m, i) => (i === at && m.role === 'assistant' ? { ...m, remembered: true } : m)) })),
    // The search is compared too, in case a new chat was started while it was looking.
    found: (at: number, n: number, search: string, found: Product[]) => setState((s) => ({ ...s, messages: s.messages.map((m, i) => (
      i === at && m.role === 'assistant' ? { ...m, buy: m.buy.map((b, x) => (x === n && b.search === search ? { ...b, found } : b)) } : m)) })),
    foundPiece: (at: number, id: string, products: Product[]) => setState((s) => ({ ...s, messages: s.messages.map((m, i) => (
      i === at && m.role === 'assistant' ? { ...m, cards: m.cards.map((c) => ({ ...c, unowned: c.unowned.map((u) => (u.id === id ? { ...u, products } : u)) })) } : m)) })),
    place,
    clear: () => {
      const was = state;
      const numbers = order.current;
      run.current++;
      order.current = [];
      place.current = 0;
      drawn.current.clear();
      setState(EMPTY);
      return () => { order.current = numbers; setState(was); };
    },
  };
}
export type Chat = ReturnType<typeof useChat>;

function CardView({ card, id, closet, offline, dislike, undo, save, wore, toGet }: { card: Card; id: string; closet: Closet; offline: boolean; toGet: ReactNode; dislike: (reason: string | null) => Promise<void>; undo: () => Promise<void>; save?: () => Promise<void>; wore?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const found = find(closet, card.itemIds);
  const items = card.kind === 'outfit' ? asWorn(found) : found;
  const { unowned } = card;
  if (!items.length && !unowned.length) return null;
  const kept = card.savedId && closet.outfits.some((o) => o.id === card.savedId);
  const idea = card.savedId && closet.ideas.some((i) => i.id === card.savedId);
  const not = closet.dislikes.find((d) => d.id === id);
  const act = async (work?: () => Promise<void>) => { setBusy(true); await work?.(); setBusy(false); };
  const no = <button className="button" disabled={busy || offline} onClick={() => void act(() => dislike(null))}>Not for me</button>;
  return (
    <section className="look" aria-label={card.name}>
      <h2>{card.name}</h2>
      {card.note && <p>{card.note}</p>}
      {card.kind === 'outfit' ? (
        <div className="suggested">
          <WornPicture items={items} unowned={unowned} />
          <ul className="dock" aria-label="Items">
            {unowned.map((u) => <li key={u.id} aria-label={`${u.name}, not owned`}><span className="stage inset"><Drawn piece={u} /></span><small>Not owned</small></li>)}
            {items.map((i) => <li key={i.id}><a className="stage" href={`#/item/${i.id}`} aria-label={i.type || !i.suggestion ? title(i) : `${title({ ...i, ...suggestedFor(i) })}?`}><Thumb photo={mainPhoto(i)} /></a></li>)}
          </ul>
        </div>
      ) : (
        <div className="grid cols3">
          {items.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}
        </div>
      )}
      {card.kind === 'outfit' && (not ? <Why dislike={not} disabled={offline} save={dislike} undo={undo} />
        : kept ? <a className="button" href={`#/outfit/${card.savedId}`}>Open saved outfit</a>
        : idea ? <a className="button" href={`#/idea/${card.savedId}`}>Open saved idea</a>
        : !save ? no
        : unowned.length ? <div className="pair">{no}<button className="main" disabled={busy || offline} onClick={() => void act(save)}>Save idea</button></div>
        : <div className="pair">{no}<button className="button" disabled={busy || offline} onClick={() => void act(wore)}>Wore this</button>
          <button className="main" disabled={busy || offline} onClick={() => void act(save)}>Save outfit</button></div>)}
      {!not && toGet}
    </section>
  );
}

// Saves the trip and its outfits together. The packing list follows from them.
function TripEnd({ trip, closet, offline, save }: { trip: NonNullable<Extract<Message, { role: 'assistant' }>['trip']>; closet: Closet; offline: boolean; save: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const extras = find(closet, trip.itemIds);
  const kept = trip.savedId && closet.trips.some((t) => t.id === trip.savedId);
  const adds = trip.tripId && closet.trips.some((t) => t.id === trip.tripId);
  return (
    <section className="look" aria-label={`Trip to ${trip.destination}`}>
      {extras.length > 0 && <><h2 className="gap">Also bring</h2><div className="grid cols3">{extras.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}</div></>}
      {kept
        ? <a className="button" href={`#/trip/${trip.savedId}`}>Open saved trip</a>
        : <button className="main" disabled={busy || offline} onClick={async () => { setBusy(true); await save(); setBusy(false); }}>{busy ? 'Saving…' : adds ? 'Add to saved trip' : 'Save trip'}</button>}
    </section>
  );
}

// Something to buy. Photos from stores cost a cent or so, so they are only looked up when asked for.
// With again, it can look once more when none of the photos from last time can be shown any longer.
export function BuyView({ buy, closet, offline, look, again, end }: { buy: ChatBuy & { found?: Product[] }; closet: Closet; offline: boolean; look: () => Promise<void>; again?: boolean; end?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  // Some stores do not let their photos be shown elsewhere. The next one takes its place.
  const [broken, setBroken] = useState<string[]>([]);
  const shown = buy.found?.filter((p) => !broken.includes(p.photo)).slice(0, 3);
  const goes = find(closet, buy.itemIds);
  return (
    <section className="look" aria-label={buy.name}>
      <h2>{buy.name}</h2>
      {buy.note && <p>{buy.note}</p>}
      {!!shown?.length && (
        <div className="grid cols3">
          {shown.map((p) => (
            <a key={p.photo} className="tile" href={p.url} target="_blank" rel="noreferrer">
              <span className="stage"><span className="picture"><img src={p.photo} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken((all) => [...all, p.photo])} /></span></span>
              <span className="caption"><b>{p.name}</b><span>{p.store}</span>{p.price && <span className="price">{p.price}</span>}</span>
            </a>
          ))}
        </div>
      )}
      {shown && !shown.length && <p role="status">No photos found</p>}
      {(!buy.found || (again && !shown?.length)) && <button className="main" disabled={busy || offline} onClick={async () => { setBusy(true); await look(); setBusy(false); }}>{busy ? 'Looking…' : 'Show photos'}</button>}
      {end}
      {goes.length > 0 && <><h3>Goes with</h3><div className="grid cols3">{goes.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}</div></>}
    </section>
  );
}

// How a piece fits, as Claude saw it or was told. It replaces what the item says only when tapped, so that is shown too.
function FitView({ fit, closet, offline, save }: { fit: ChatFit; closet: Closet; offline: boolean; save: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const item = closet.items.find((i) => i.id === fit.itemId);
  if (!item) return null;
  const done = item.fits === fit.fits && (item.spots ?? null) === fit.spots;
  return (
    <div className="offer" role="group" aria-label={`How ${title(item)} fits`}>
      <span className="stage"><Thumb photo={mainPhoto(item)} /></span>
      <p><b>{title(item)}</b><b>{sayFit(fit)}</b>{item.fits && !done && <span>Now: {sayFit(item)}</span>}</p>
      {done ? <span className="kept">Saved</span> : <button disabled={busy || offline || item.archived} onClick={async () => { setBusy(true); await save(); setBusy(false); }}>{busy ? 'Saving…' : 'Save'}</button>}
    </div>
  );
}

function Remember({ line, done, offline, save }: { line: string; done?: boolean; offline: boolean; save: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="offer" role="group" aria-label="Add to My style">
      <p><b>{line}</b></p>
      {done ? <a className="button" href="#/style">My style</a>
        : <button disabled={busy || offline} onClick={async () => { setBusy(true); await save(); setBusy(false); }}>{busy ? 'Saving…' : 'Add to My style'}</button>}
    </div>
  );
}

export function ChatPage({ closet, update, chat, reload, say, offline }: Shared) {
  const { messages, draft, busy, error } = chat;
  const talk = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const count = useRef(messages.length);
  // The box grows with what is typed, up to a few lines.
  useLayoutEffect(() => {
    box.current!.style.height = 'auto';
    box.current!.style.height = `${Math.min(box.current!.scrollHeight, 140)}px`;
  }, [draft]);
  // Brings the newest question to the top, so its answer is read from the start.
  useEffect(() => {
    if (count.current === messages.length) return;
    count.current = messages.length;
    [...document.querySelectorAll('.asked')].at(-1)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [messages.length]);
  // The iPhone keyboard covers the bottom of the page, so while typing the page is only as tall as what is left of the screen.
  // The rest of the time its size never depends on what the iPhone says is covered, because that can be wrong after the keyboard closes.
  useEffect(() => {
    const seen = window.visualViewport;
    const main = talk.current!.parentElement!;
    const field = box.current!;
    if (!seen) return;
    const fit = () => {
      const typing = document.activeElement === field && covered() > 0;
      main.style.height = typing ? `${seen.height}px` : '';
      main.style.top = typing ? `${seen.offsetTop}px` : '';
      if (document.activeElement !== field && (scrollY || seen.offsetTop)) scrollTo(0, 0);
    };
    let wait: ReturnType<typeof setTimeout>;
    // The keyboard takes a moment to slide away, and the iPhone may still move the page until then.
    const closed = () => { fit(); clearTimeout(wait); wait = setTimeout(fit, 350); };
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    field.addEventListener('focus', fit);
    field.addEventListener('blur', closed);
    return () => {
      clearTimeout(wait);
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
      field.removeEventListener('focus', fit);
      field.removeEventListener('blur', closed);
      main.style.height = main.style.top = '';
    };
  }, []);
  // Coming back to a chat opens it where it was left.
  useLayoutEffect(() => {
    const list = talk.current!;
    list.scrollTop = chat.place.current;
    const keep = () => { chat.place.current = list.scrollTop; };
    list.addEventListener('scroll', keep, { passive: true });
    return () => list.removeEventListener('scroll', keep);
  }, []);

  // The outfit's id is chosen once per answer, so trying again after a failure never makes a second copy.
  const wore = async (at: number, n: number, card: Card, id: string) => {
    try {
      await api('/outfits/save', { id, name: card.name, itemIds: find(closet, card.itemIds).map((i) => i.id) });
      await woreToday(id);
      await reload();
      chat.saved(at, n, id);
      location.hash = `#/outfit/${id}`;
      say({ text: 'Marked as worn today' });
    } catch (e) { say({ text: message(e) }); }
  };
  // With something they do not own yet, it is saved as an idea instead.
  const save = async (at: number, n: number, card: Card, id: string) => {
    try {
      if (card.unowned.length) {
        await saveIdea({ id, name: card.name, note: card.note, itemIds: find(closet, card.itemIds).map((i) => i.id), unowned: card.unowned });
        await reload();
        chat.saved(at, n, id);
        say({ text: 'Idea saved' });
        return;
      }
      await api('/outfits/save', { id, name: card.name, itemIds: find(closet, card.itemIds).map((i) => i.id) });
      await reload();
      chat.saved(at, n, id);
      say({ text: 'Outfit saved' });
    } catch (e) { say({ text: message(e) }); }
  };
  const saveTrip = async (at: number, m: Extract<Message, { role: 'assistant' }>) => {
    const trip = m.trip!;
    // Adding to a saved trip keeps everything that is already in it.
    const old = closet.trips.find((t) => t.id === trip.tripId);
    const id = old?.id ?? trip.newId;
    try {
      const looks = m.cards.map((card, n) => ({ card, id: m.ids[n], itemIds: find(closet, card.itemIds).map((i) => i.id) })).filter((l) => l.card.kind === 'outfit' && l.itemIds.length && !closet.dislikes.some((d) => d.id === l.id));
      for (const l of looks) await api('/outfits/save', { id: l.id, name: l.card.name, itemIds: l.itemIds });
      const { destination, startDate, endDate } = old ?? trip;
      await api('/trips/save', {
        id, destination, startDate, endDate, outfitIds: [...new Set([...(old?.outfitIds ?? []), ...looks.map((l) => l.id)])],
        itemIds: [...new Set([...(old?.itemIds ?? []), ...find(closet, trip.itemIds).map((i) => i.id)])],
      });
      await reload();
      chat.savedTrip(at, id);
      say({ text: old ? 'Added to trip' : 'Trip saved' });
    } catch (e) { say({ text: message(e) }); }
  };
  // Its id is also chosen once per answer. Tapping a reason later changes only the reason.
  const dislike = async (card: Card, id: string, reason: string | null) => {
    try {
      await saveDislike({ id, name: card.name, reason, itemIds: find(closet, card.itemIds).map((i) => i.id), missing: 0, unowned: card.unowned });
      await reload();
    } catch (e) { say({ text: message(e) }); }
  };
  const undislike = async (id: string) => {
    try {
      await api('/dislikes/delete', { id });
      await reload();
    } catch (e) { say({ text: message(e) }); }
  };
  const saveFit = async ({ itemId, fits, spots }: ChatFit) => {
    try {
      await api('/items/details', { itemIds: [itemId], set: { fits, spots } });
      await reload();
      say({ text: 'Saved' });
    } catch (e) { say({ text: message(e) }); }
  };
  const remember = async (at: number, line: string) => {
    try {
      const { style } = await api<{ style: Style }>('/style/remember', { text: line });
      update((c) => ({ ...c, style }));
      chat.remembered(at);
      say({ text: 'Added to My style' });
    } catch (e) { say({ text: message(e) }); }
  };
  const look = async (at: number, n: number, search: string, id: string) => {
    try {
      const { products, spent } = await api<{ products: Product[]; spent: number }>('/products', { search });
      update((c) => (c.ai ? { ...c, ai: { ...c.ai, spent } } : c));
      chat.found(at, n, search, products);
      const wish = closet.wishes.find((w) => w.id === id);
      if (wish && products.length) { await saveWish({ ...wish, products }); await reload(); }
    } catch (e) { say({ text: message(e) }); }
  };
  const lookFor = async (at: number, piece: Unowned) => {
    try {
      chat.foundPiece(at, piece.id, await findPiece(piece, closet, update));
      await reload();
    } catch (e) { say({ text: message(e) }); }
  };
  const wishFor = async ({ newId, found, ...buy }: Extract<Message, { role: 'assistant' }>['buy'][number]) => {
    setWishing(newId);
    try {
      await saveWish({ ...buy, id: newId, products: found?.length ? found : null });
      await reload();
      say({ text: 'Added to wish list' });
    } catch (e) { say({ text: message(e) }); }
    setWishing('');
  };
  const [wishing, setWishing] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  // Nothing is sent while a photo is being opened, or it would go without the photo.
  const [opening, setOpening] = useState(false);
  const send = () => { if (!opening) chat.send(); };
  const ready = !!closet.ai?.ready;
  return (
    <>
      {/* A tap on the messages always puts the keyboard away. */}
      <div className="talk" ref={talk} onClick={() => { if (TOUCH) box.current?.blur(); }}>
      <h1><span>Chat</span></h1>
      {!messages.length && ready && !offline && <div className="finder end"><button className="filter" onClick={() => chat.start(TODAY)}>Today’s outfit</button></div>}
      {messages.length > 0 && (
        <div className="finder end"><button className="filter" disabled={busy} onClick={() => {
          const undo = chat.clear();
          say({ text: 'Chat cleared', undo: async () => undo() });
        }}>New chat</button></div>
      )}
      <div className="chat" role="log" aria-label="Chat with Claude">
        {messages.map((m, at) => (m.role === 'user'
          ? (
            <p key={at} className="asked">
              {m.photo && <img className="shown" src={`data:image/jpeg;base64,${m.photo}`} alt="Your photo" />}
              {find(closet, m.photo ? [] : m.itemIds ?? []).map((i) => <span key={i.id} className="stage"><Thumb photo={mainPhoto(i)} /></span>)}
              {m.text}
            </p>
          )
          : (
            <div key={at}>
              {m.text && <p className="said">{m.text}</p>}
              {m.trip && <h2 className="trip">{m.trip.destination}{(m.trip.startDate || m.trip.endDate) && <span>{dates(m.trip)}</span>}</h2>}
              {m.cards.map((card, n) => <CardView key={n} card={card} id={m.ids[n]} closet={closet} offline={offline} dislike={(reason) => dislike(card, m.ids[n], reason)} undo={() => undislike(m.ids[n])}
                toGet={card.unowned.length > 0 && <ToGet unowned={card.unowned} itemIds={card.itemIds} closet={closet} offline={offline} look={(u) => lookFor(at, u)} reload={reload} say={say} />} save={m.trip ? undefined : () => save(at, n, card, m.ids[n])} wore={() => wore(at, n, card, m.ids[n])} />)}
              {m.trip && <TripEnd trip={m.trip} closet={closet} offline={offline} save={() => saveTrip(at, m)} />}
              {m.buy.map((b, n) => <BuyView key={`buy ${n}`} buy={b} closet={closet} offline={offline} look={() => look(at, n, b.search, b.newId)}
                end={closet.wishes.some((w) => w.id === b.newId) ? <a className="button" href="#/wishes">Open wish list</a>
                  : <button className="button" disabled={wishing === b.newId || offline} onClick={() => void wishFor(b)}>Add to wish list</button>} />)}
              {m.fits.map((f) => <FitView key={f.itemId} fit={f} closet={closet} offline={offline} save={() => saveFit(f)} />)}
              {m.remember && <Remember line={m.remember} done={m.remembered} offline={offline} save={() => remember(at, m.remember!)} />}
            </div>
          )))}
        {busy && <p className="said hint" role="status">Claude is thinking…</p>}
        {error && <p className="said" role="alert">{error} <button className="word" disabled={offline} onClick={chat.retry}>Try again</button></p>}
        {!ready && !offline && <p className="said" role="status">Claude is not set up</p>}
      </div>
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {chat.photo && <div className="attached"><img src={`data:image/jpeg;base64,${chat.photo}`} alt="Photo to send" /><button type="button" className="square" aria-label="Remove photo" onClick={() => chat.attach(null)}><Icon name="x" /></button></div>}
        <input ref={picker} type="file" accept="image/*" aria-label="Photo to ask about" hidden onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setOpening(true);
          try { chat.attach(await forClaude(file)); } catch (err) { say({ text: message(err) }); }
          setOpening(false);
        }} />
        <button type="button" className="square camera" aria-label="Add a photo" disabled={offline || !ready} onClick={() => picker.current!.click()}><Icon name="photos" /></button>
        <textarea ref={box} rows={1} value={draft} maxLength={MOST_CHARS} aria-label="Message" placeholder={chat.photo ? 'Should I buy this?' : 'Message'} enterKeyHint="send" disabled={offline || !ready}
          onChange={(e) => chat.write(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {/* A tap must not close the keyboard before it counts, because the button would move away from under it. */}
        <button className="main" aria-label="Send" onMouseDown={(e) => e.preventDefault()} disabled={busy || opening || offline || !ready || (!draft.trim() && !chat.photo)}><Icon name="send" /></button>
      </form>
    </>
  );
}
