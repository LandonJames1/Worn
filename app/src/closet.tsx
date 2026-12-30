import { useState } from 'react';
import type { ReactNode } from 'react';
import { GROUPS } from '../../shared/lists';
import { packingIds } from '../../shared/plans';
import type { Field, Group } from '../../shared/lists';
import type { Chat } from './chat';
import { usePinch } from './pinch';
import { api, deleteForever } from './api';
import type { Closet, Item } from './api';
import { DetailsSheet, LABEL } from './details';
import { CAN_MISS, EVERYTHING, FACETS, filtersOn, flip, groupOf, matches, missingCount, narrowed, options } from './filter';
import type { Facet, View } from './filter';
import { acceptSuggestions, inWords, suggestedFor, waitingForReview, withSuggestions } from './suggest';
import type { Helper } from './suggest';
import type { Target } from './upload';
import { Icon, Sheet, Swatch, Tile, message, plural } from './ui';

export type Toast = { text: string; undo?: () => Promise<unknown> };
export type Shared = {
  closet: Closet; update: (f: (c: Closet) => Closet) => void; reload: () => Promise<void>; say: (t: Toast) => void; offline: boolean;
  panel: ReactNode; helper: Helper; adding: boolean; add: (to?: Target) => void; view: View; setView: (v: View) => void; chat: Chat;
};

// Said before deleting items, so an outfit or trip never loses something by surprise.
export function usedIn({ outfits, trips }: Closet, ids: string[]) {
  const has = (list: string[]) => list.some((id) => ids.includes(id));
  const [o, t] = [outfits.filter((x) => has(x.itemIds)).length, trips.filter((x) => has(packingIds(x, outfits))).length];
  const parts = [o && plural(o, 'outfit'), t && plural(t, 'trip')].filter(Boolean);
  return parts.length ? ` This also removes ${ids.length === 1 ? 'it' : 'them'} from ${parts.join(' and ')}.` : '';
}

// Asks Claude something from another page, and goes to the chat to show the answer.
export function askClaude({ chat, say }: Pick<Shared, 'chat' | 'say'>, text: string, about?: Parameters<Chat['start']>[1]) {
  if (chat.start(text, about)) location.hash = '#/chat';
  else say({ text: 'Claude is still answering' });
}

export const archive = (itemIds: string[], archived: boolean) => api('/items/archive', { itemIds, archived });

// Picking items, and the actions for what is picked. Only items on screen count, so nothing hidden is ever changed.
function usePicking({ closet, reload, say }: Shared, visible: Item[], place: 'closet' | 'review' | 'archive') {
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = picked.map((id) => visible.find((i) => i.id === id)).filter((i): i is Item => !!i);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  const n = items.length;
  const offered = place === 'review' ? items.filter((i) => Object.keys(suggestedFor(i)).length) : [];
  const accept = async () => {
    try {
      const undo = await acceptSuggestions(offered);
      setPicked([]);
      say({ text: `Accepted for ${plural(offered.length, 'item')}`, undo });
    } finally { await reload(); }
  };
  // Takes the place of the bottom bar while something is picked.
  const bar = n > 0 && (
    <div className="actions" role="toolbar" aria-label="Actions for selected items">
      <button className="danger" disabled={busy} onClick={() => {
        const photos = items.reduce((sum, i) => sum + i.photos.length, 0);
        if (!confirm(`Delete ${plural(n, 'item')} (${plural(photos, 'photo')})?${usedIn(closet, items.map((i) => i.id))} This cannot be undone.`)) return;
        void act(async () => { await deleteForever({ itemIds: items.map((i) => i.id) }); setPicked([]); await reload(); });
      }}>Delete</button>
      {place === 'archive' && <button className="main" disabled={busy} onClick={() => act(async () => {
        await archive(items.map((i) => i.id), false);
        setPicked([]);
        await reload();
        say({ text: `Restored ${plural(n, 'item')}` });
      })}>Restore ({n})</button>}
      {place === 'closet' && <button disabled={busy} onClick={() => act(async () => {
        const ids = items.map((i) => i.id);
        await archive(ids, true);
        setPicked([]);
        await reload();
        say({ text: `Archived ${plural(n, 'item')}`, undo: () => archive(ids, false) });
      })}>Archive</button>}
      {place === 'review' && items.every((i) => i.type) ? <button disabled={busy} onClick={() => act(async () => {
        await Promise.all(items.map((i) => api('/suggestions/dismiss', { itemId: i.id })));
        setPicked([]);
        await reload();
      })}>Dismiss</button> : place !== 'archive' && <button disabled={n < 2 || busy} onClick={() => act(async () => {
        const { undoId } = await api<{ undoId: string }>('/items/group', { itemIds: items.map((i) => i.id) });
        setPicked([]);
        await reload();
        say({ text: `${n} items are now one`, undo: () => api(`/groupings/${undoId}/undo`, {}) });
      })}>Same item</button>}
      {place !== 'archive' && <button className={offered.length ? '' : 'main'} disabled={busy} onClick={() => setEditing(true)}>Details ({n})</button>}
      {offered.length > 0 && <button className="main" disabled={busy} onClick={() => act(accept)}>Accept ({offered.length})</button>}
    </div>
  );
  const sheet = editing && n > 0 && (
    <DetailsSheet items={items} close={() => setEditing(false)} saved={async (count) => {
      setEditing(false);
      setPicked([]);
      await reload();
      say({ text: `Saved ${plural(count, 'item')}` });
    }} />
  );
  const all = visible.length > 0 && visible.every((i) => picked.includes(i.id));
  return {
    head: (cancel?: () => void) => (
      <div className="finder picker">
        <button className="word" onClick={() => setPicked(all ? [] : visible.map((i) => i.id))}>{all ? 'Select none' : 'Select all'}</button>
        <span aria-live="polite">{n} selected</span>
        <button className="word" disabled={!cancel && !n} onClick={() => { setPicked([]); cancel?.(); }}>{cancel ? 'Cancel' : 'Clear'}</button>
      </div>
    ),
    picked, setPicked, bar, sheet,
    toggle: (id: string) => setPicked((all) => (all.includes(id) ? all.filter((i) => i !== id) : [...all, id])),
  };
}

type Picking = ReturnType<typeof usePicking>;
// Tapping picks an item. The corner button opens it.
function PickGrid({ items, more = [], pick, offline }: { items: Item[]; more?: Item[]; pick: Picking; offline: boolean }) {
  const grid = (list: Item[]) => (
    <div className="grid cols3">
      {list.map((item) => (
        <div className="cell" key={item.id}>
          <Tile item={item} picking={!offline} picked={pick.picked.includes(item.id)} caption={false} note={inWords(suggestedFor(item))} noteName={suggestedFor(item).name}
            onClick={() => (offline ? void (location.hash = `#/item/${item.id}`) : pick.toggle(item.id))} />
          {!offline && <a className="open" href={`#/item/${item.id}`} aria-label="Look closer"><Icon name="expand" /></a>}
        </div>
      ))}
    </div>
  );
  return (
    <>
      {!offline && pick.head()}
      {items.length > 0 && grid(items)}
      {more.length > 0 && <><h2 className="section"><span>Suggestions</span><small>{more.length}</small></h2>{grid(more)}</>}
      {!offline && pick.bar}
      {pick.sheet}
    </>
  );
}

export function ReviewPage(props: Shared) {
  const { offline, helper } = props;
  const items = waitingForReview(props.closet);
  // Items already in the closet that Claude can add something to, such as more colors.
  const more = withSuggestions(props.closet);
  const pick = usePicking(props, [...items, ...more], 'review');
  return (
    <>
      <h1><span>Review</span><small>{items.length}</small></h1>
      {props.panel}
      {items.length + more.length ? (
        <>
          {helper.left > 0 && <p className="hint pad" role="status">Claude is looking at {plural(helper.left, 'photo')}…</p>}
          {helper.problem && !offline && <p className="pad notice" role="status">No suggestions right now. {helper.problem} <button className="word" onClick={helper.retry}>Try again</button></p>}
          <PickGrid items={items} more={more} pick={pick} offline={offline} />
        </>
      ) : !props.adding && <div className="empty"><p>Everything has a type.</p><a className="main" href="#/">Go to closet</a></div>}
    </>
  );
}

export function ArchivePage(props: Shared) {
  const items = props.closet.items.filter((i) => i.archived);
  const pick = usePicking(props, items, 'archive');
  return (
    <>
      <h1><span>Archive</span><small>{items.length}</small></h1>
      {items.length
        ? <PickGrid items={items} pick={pick} offline={props.offline} />
        : <div className="empty"><p>Nothing is archived.</p></div>}
    </>
  );
}

const facetName = (f: Facet) => (f === 'group' ? 'Kind' : LABEL[f]);
const missingLabel = (f: Field) => (f === 'fits' ? 'Fit on me not set' : `No ${LABEL[f].toLowerCase()}`);

function FilterSheet({ items, view, setView, close }: { items: Item[]; view: View; setView: (v: View) => void; close: () => void }) {
  const n = items.filter((i) => matches(i, view)).length;
  const choice = (label: string, on: boolean, count: number, press: () => void, swatch?: ReactNode) => (
    <button key={label} className="choice" aria-pressed={on} disabled={!count && !on} aria-label={`${label}, ${plural(count, 'item')}`} onClick={press}>
      {swatch}{label}<small>{count}</small></button>
  );
  return (
    <Sheet heading="Filter" close={close} foot={
      <div className="pair"><button disabled={!filtersOn(view)} onClick={() => setView({ ...EVERYTHING, text: view.text })}>Clear</button>
        <button className="main" onClick={close}>Show {plural(n, 'item')}</button></div>
    }>
      {FACETS.map((f) => {
        const list = options(items, view, f);
        return list.length > 0 && (
          <div key={f}><h3>{facetName(f)}</h3><div className="choices" role="group" aria-label={facetName(f)}>
            {list.map(({ value, count }) => choice(value, view[f].includes(value), count, () => setView({ ...view, [f]: flip(view[f], value) }),
              f === 'color' && <Swatch color={value} />))}
          </div></div>
        );
      })}
      <h3>Worn</h3>
      <div className="choices" role="group" aria-label="Worn">
        {choice('Not worn yet', view.unworn, items.filter((i) => matches(i, { ...view, unworn: true })).length, () => setView({ ...view, unworn: !view.unworn }))}
      </div>
      <h3>Missing details</h3>
      <div className="choices" role="group" aria-label="Missing details">
        {CAN_MISS.map((f) => choice(missingLabel(f), view.missing.includes(f), missingCount(items, view, f), () => setView({ ...view, missing: flip(view.missing, f) })))}
      </div>
    </Sheet>
  );
}

// Search, filters, and the clothes themselves. Used by the closet, and for choosing items for outfits and trips.
export function Browser({ items, waiting = [], view, setView, bar, extra, picked, onTap }: {
  items: Item[]; waiting?: Item[]; view: View; setView: (v: View) => void; bar?: ReactNode; extra?: ReactNode; picked?: string[]; onTap: (id: string) => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const cols = usePinch();
  const shown = items.filter((i) => matches(i, view));
  // A search also finds items that are still waiting for review.
  const early = view.text.trim() ? waiting.filter((i) => matches(i, view)) : [];
  const names = Object.keys(GROUPS) as Group[];
  const on = filtersOn(view);
  const chip = (label: string, remove: () => void) => (
    <button key={label} className="chip" aria-label={`Remove filter: ${label}`} onClick={remove}>{label}<Icon name="x" /></button>
  );
  return (
    <>
      {bar || (
        <form className="finder" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
          <div className="search"><Icon name="search" />
            <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label="Search your closet" placeholder="Search"
              value={view.text} onChange={(e) => setView({ ...view, text: e.target.value })} />
            {view.text && <button type="button" className="square" aria-label="Clear search" onClick={() => setView({ ...view, text: '' })}><Icon name="x" /></button>}
          </div>
          <button type="button" className={`filter${on ? ' on' : ''}`} aria-label={on ? `Filter, ${on} on` : 'Filter'} onClick={() => setFiltering(true)}><Icon name="filter" />{on > 0 && on}</button>
          {extra}
        </form>
      )}
      {on > 0 && (
        <div className="chips" role="group" aria-label="Filters in use">
          {FACETS.flatMap((f) => view[f].map((x) => chip(f === 'size' ? `Size ${x}` : f === 'pattern' && x === 'Other' ? 'Other pattern' : x, () => setView({ ...view, [f]: flip(view[f], x) }))))}
          {view.unworn && chip('Not worn yet', () => setView({ ...view, unworn: false }))}
          {view.missing.map((f) => chip(missingLabel(f), () => setView({ ...view, missing: flip(view.missing, f) })))}
        </div>
      )}
      <p className="found" aria-live="polite">{narrowed(view) && `${shown.length + early.length} of ${plural(items.length + waiting.length, 'item')}`}</p>
      {!shown.length && !early.length && <div className="empty"><p>Nothing in your closet matches.</p><button className="main" onClick={() => setView(EVERYTHING)}>Show everything</button></div>}
      {names.map((name) => ({ name, items: shown.filter((i) => groupOf(i) === name) })).filter((s) => s.items.length).map(({ name, items: list }, s) => (
        <section key={name}>
          <h2 className="section"><span>{name}</span><small>{list.length}</small></h2>
          <div className={`grid cols${cols}`}>
            {list.map((item, i) => (
              <Tile key={item.id} item={item} lead={cols === 2 && s === 0 && i === 0 && list.length % 2 === 1} caption={cols < 4}
                picking={!!picked} picked={picked?.includes(item.id)} onClick={() => onTap(item.id)} />
            ))}
          </div>
        </section>
      ))}
      {early.length > 0 && (
        <section>
          <h2 className="section"><span>To review</span><small>{early.length}</small></h2>
          <div className={`grid cols${cols}`}>
            {early.map((item) => <Tile key={item.id} item={item} caption={cols < 4} onClick={() => onTap(item.id)} />)}
          </div>
        </section>
      )}
      {filtering && <FilterSheet items={items} view={view} setView={setView} close={() => setFiltering(false)} />}
    </>
  );
}

export const inCloset = (closet: Closet) => closet.items.filter((i) => i.type && !i.archived);

export function ClosetPage(props: Shared) {
  const { closet, offline, view, setView } = props;
  const [selecting, setSelecting] = useState(false);
  const typed = inCloset(closet);
  const untyped = waitingForReview(closet);
  const waiting = untyped.length;
  const adding = withSuggestions(closet).length;
  const pick = usePicking(props, typed.filter((i) => matches(i, view)), 'closet');
  const picking = selecting && !offline && typed.length > 0;
  return (
    <>
      <h1 className={`top${typed.length > 99 && (waiting || adding) > 9 ? ' tight' : ''}`} aria-label={`Closet, ${plural(typed.length, 'item')}`}><span>Closet</span>{waiting + adding > 0 && !picking && <a className="todo" href="#/review"><b><span>{waiting || adding} to review</span></b></a>}<small aria-label={plural(typed.length, 'item')}>{typed.length}</small></h1>
      {props.panel}
      {typed.length > 0 && (
        <Browser items={typed} waiting={picking ? [] : untyped} view={view} setView={setView} bar={picking && pick.head(() => setSelecting(false))} picked={picking ? pick.picked : undefined}
          extra={!offline && <button type="button" className="filter" onClick={() => setSelecting(true)}>Select</button>}
          onTap={(id) => (picking ? pick.toggle(id) : void (location.hash = `#/item/${id}`))} />
      )}
      {!typed.length && !waiting && !props.adding && (
        <div className="empty"><p>Your closet is empty.</p>
          {!offline && <button className="main" onClick={() => props.add()}>Add photos</button>}</div>
      )}
      {picking && pick.bar}
      {pick.sheet}
    </>
  );
}
