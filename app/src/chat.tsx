import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MOST_CHARS, MOST_SHEETS, PER_SHEET, SHEET } from '../../shared/chat';
import type { ChatAnswer, ChatBuy, ChatCard, ChatMessage, ChatTrip } from '../../shared/chat';
import type { Product } from '../../shared/shop';
import { LOOKS_PER_SHEET, LOOK_SHEET } from '../../shared/style';
import type { Style } from '../../shared/style';
import { api, loadThumb, savedPlace } from './api';
import type { Closet, Shown } from './api';
import type { Shared } from './closet';
import { fit } from './cutout';
import { Figure, JacketButton } from './figure';
import { covered, TOUCH } from './keyboard';
import { asWorn, find } from './outfits';
import { suggestedFor } from './suggest';
import { dates } from './trips';
import { Icon, Tile, mainPhoto, message, title } from './ui';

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
type Message = { role: 'user'; text: string } | { role: 'assistant'; text: string; cards: Card[]; trip: (ChatTrip & { newId: string; savedId?: string }) | null; ids: string[]; remember: string | null; remembered?: boolean; buy: (ChatBuy & { found?: Product[] })[] };
type State = { messages: Message[]; draft: string; busy: boolean; error: string };
const EMPTY: State = { messages: [], draft: '', busy: false, error: '' };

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
  useEffect(() => { open = state.messages.length > 0; }, [state.messages]);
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
      const answer = await api<Partial<ChatAnswer> & { spent?: number; error?: string }>('/chat', {
        itemIds: order.current, sheets, messages: messages satisfies ChatMessage[], place: savedPlace(), lookIds: looks.map((l) => l.id), lookSheets,
        today: [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-'),
      });
      if (mine !== run.current) return;
      if (answer.spent !== undefined) update((c) => (c.ai ? { ...c, ai: { ...c.ai, spent: answer.spent! } } : c));
      if (answer.error || !answer.cards) throw new Error(answer.error ?? 'Claude did not finish its answer. Try again.');
      const { text = '', cards, trip = null, remember = null, buy = [] } = answer;
      change({ messages: [...messages, { role: 'assistant', text, cards, trip: trip && { ...trip, newId: crypto.randomUUID() }, ids: cards.map(() => crypto.randomUUID()), remember, buy }], busy: false });
    } catch (e) {
      if (mine === run.current) change({ busy: false, error: message(e) });
    }
  };
  return {
    ...state,
    write: (draft: string) => change({ draft }),
    send: () => {
      const text = state.draft.trim();
      if (!text || state.busy) return;
      // A question that failed is replaced by the new one, so questions and answers always alternate.
      const before = state.messages.at(-1)?.role === 'user' ? state.messages.slice(0, -1) : state.messages;
      // Puts the keyboard away, so the answer has the whole screen.
      if (TOUCH) (document.activeElement as HTMLElement | null)?.blur();
      change({ draft: '' });
      void ask([...before, { role: 'user', text }]);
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

function CardView({ card, closet, offline, save }: { card: Card; closet: Closet; offline: boolean; save?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [jacket, setJacket] = useState(true);
  const found = find(closet, card.itemIds);
  const items = card.kind === 'outfit' ? asWorn(found) : found;
  if (!items.length) return null;
  const kept = card.savedId && closet.outfits.some((o) => o.id === card.savedId);
  return (
    <section className="look" aria-label={card.name}>
      <h2>{card.name}</h2>
      {card.note && <p>{card.note}</p>}
      {card.kind === 'outfit' ? (
        <div className="suggested">
          <span className="stage" role="img" aria-label="Outfit"><Figure items={items} jacket={jacket} /></span>
          <div>
            <JacketButton items={items} on={jacket} set={setJacket} />
            <ul>{items.map((i) => <li key={i.id}><a href={`#/item/${i.id}`}>{i.type || !i.suggestion ? title(i) : `${title({ ...i, ...suggestedFor(i) })}?`}</a></li>)}</ul>
          </div>
        </div>
      ) : (
        <div className="grid cols3">
          {items.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}
        </div>
      )}
      {save && card.kind === 'outfit' && (kept
        ? <a className="button" href={`#/outfit/${card.savedId}`}>Open saved outfit</a>
        : <button className="main" disabled={busy || offline} onClick={async () => { setBusy(true); await save(); setBusy(false); }}>{busy ? 'Saving…' : 'Save outfit'}</button>)}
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
function BuyView({ buy, closet, offline, look }: { buy: ChatBuy & { found?: Product[] }; closet: Closet; offline: boolean; look: () => Promise<void> }) {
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
      {!buy.found && <button className="main" disabled={busy || offline} onClick={async () => { setBusy(true); await look(); setBusy(false); }}>{busy ? 'Looking…' : 'Show photos'}</button>}
      {goes.length > 0 && <><h3>Goes with</h3><div className="grid cols3">{goes.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}</div></>}
    </section>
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

  const save = async (at: number, n: number, card: Card) => {
    const id = crypto.randomUUID();
    try {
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
      const looks = m.cards.map((card, n) => ({ card, id: m.ids[n], itemIds: find(closet, card.itemIds).map((i) => i.id) })).filter((l) => l.card.kind === 'outfit' && l.itemIds.length);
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
  const remember = async (at: number, line: string) => {
    try {
      const { style } = await api<{ style: Style }>('/style/remember', { text: line });
      update((c) => ({ ...c, style }));
      chat.remembered(at);
      say({ text: 'Added to My style' });
    } catch (e) { say({ text: message(e) }); }
  };
  const look = async (at: number, n: number, search: string) => {
    try {
      const { products, spent } = await api<{ products: Product[]; spent: number }>('/products', { search });
      update((c) => (c.ai ? { ...c, ai: { ...c.ai, spent } } : c));
      chat.found(at, n, search, products);
    } catch (e) { say({ text: message(e) }); }
  };
  const ready = !!closet.ai?.ready;
  return (
    <>
      {/* A tap on the messages always puts the keyboard away. */}
      <div className="talk" ref={talk} onClick={() => { if (TOUCH) box.current?.blur(); }}>
      <h1><span>Chat</span></h1>
      {messages.length > 0 && (
        <div className="finder end"><button className="filter" disabled={busy} onClick={() => {
          const undo = chat.clear();
          say({ text: 'Chat cleared', undo: async () => undo() });
        }}>New chat</button></div>
      )}
      <div className="chat" role="log" aria-label="Chat with Claude">
        {messages.map((m, at) => (m.role === 'user'
          ? <p key={at} className="asked">{m.text}</p>
          : (
            <div key={at}>
              {m.text && <p className="said">{m.text}</p>}
              {m.trip && <h2 className="trip">{m.trip.destination}{(m.trip.startDate || m.trip.endDate) && <span>{dates(m.trip)}</span>}</h2>}
              {m.cards.map((card, n) => <CardView key={n} card={card} closet={closet} offline={offline} save={m.trip ? undefined : () => save(at, n, card)} />)}
              {m.trip && <TripEnd trip={m.trip} closet={closet} offline={offline} save={() => saveTrip(at, m)} />}
              {m.buy.map((b, n) => <BuyView key={`buy ${n}`} buy={b} closet={closet} offline={offline} look={() => look(at, n, b.search)} />)}
              {m.remember && <Remember line={m.remember} done={m.remembered} offline={offline} save={() => remember(at, m.remember!)} />}
            </div>
          )))}
        {busy && <p className="said hint" role="status">Claude is thinking…</p>}
        {error && <p className="said" role="alert">{error} <button className="word" disabled={offline} onClick={chat.retry}>Try again</button></p>}
        {!ready && !offline && <p className="said" role="status">Claude is not set up</p>}
      </div>
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); chat.send(); }}>
        <textarea ref={box} rows={1} value={draft} maxLength={MOST_CHARS} aria-label="Message" placeholder="Message" enterKeyHint="send" disabled={offline || !ready}
          onChange={(e) => chat.write(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); chat.send(); } }} />
        {/* A tap must not close the keyboard before it counts, because the button would move away from under it. */}
        <button className="main" aria-label="Send" onMouseDown={(e) => e.preventDefault()} disabled={busy || offline || !ready || !draft.trim()}><Icon name="send" /></button>
      </form>
    </>
  );
}
