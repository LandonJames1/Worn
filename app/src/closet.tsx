import { useState } from 'react';
import type { ReactNode } from 'react';
import { GROUPS } from '../../shared/lists';
import { packingIds } from '../../shared/plans';
import type { Field, Group } from '../../shared/lists';
import { usePinch } from './pinch';
import { api, deleteForever } from './api';
import type { Closet, Item } from './api';
import { DetailsSheet, LABEL } from './details';
import { CAN_MISS, EVERYTHING, FACETS, filtersOn, flip, groupOf, matches, missingCount, narrowed, options } from './filter';
import type { View } from './filter';
import { inWords, suggestedFor, waitingForReview } from './suggest';
import type { Helper } from './suggest';
import type { Target } from './upload';
import { Icon, Sheet, Swatch, Tile, message, plural } from './ui';

export type Toast = { text: string; undo?: () => Promise<unknown> };
export type Shared = {
  closet: Closet; update: (f: (c: Closet) => Closet) => void; reload: () => Promise<void>; say: (t: Toast) => void; offline: boolean;
  panel: ReactNode; helper: Helper; adding: boolean; add: (to?: Target) => void; view: View; setView: (v: View) => void;
};

// Said before deleting items, so an outfit or trip never loses something by surprise.
export function usedIn({ outfits, trips }: Closet, ids: string[]) {
  const has = (list: string[]) => list.some((id) => ids.includes(id));
  const [o, t] = [outfits.filter((x) => has(x.itemIds)).length, trips.filter((x) => has(packingIds(x, outfits))).length];
  const parts = [o && plural(o, 'outfit'), t && plural(t, 'trip')].filter(Boolean);
  return parts.length ? ` This also removes ${ids.length === 1 ? 'it' : 'them'} from ${parts.join(' and ')}.` : '';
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
    // Items with the same suggestions are saved together.
    const groups = new Map<string, string[]>();
    for (const i of offered) {
      const key = JSON.stringify(suggestedFor(i));
      groups.set(key, [...(groups.get(key) ?? []), i.id]);
    }
    const each = (work: (itemIds: string[], set: object) => Promise<unknown>) => Promise.all([...groups].map(([key, ids]) => work(ids, JSON.parse(key))));
    try {
      await each((itemIds, set) => api('/items/details', { itemIds, set, onlyBlank: true }));
      setPicked([]);
      say({
        text: `Accepted for ${plural(offered.length, 'item')}`,
        undo: () => each((itemIds, set) => api('/items/details', { itemIds, set: Object.fromEntries(Object.keys(set).map((f) => [f, null])) })),
      });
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
      {place !== 'archive' && <button disabled={n < 2 || busy} onClick={() => act(async () => {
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
        <span aria-live="polite">{n ? `${n} selected` : 'Tap to select'}</span>
        <button className="word" disabled={!cancel && !n} onClick={() => { setPicked([]); cancel?.(); }}>{cancel ? 'Cancel' : 'Clear'}</button>
      </div>
    ),
    picked, setPicked, bar, sheet,
    toggle: (id: string) => setPicked((all) => (all.includes(id) ? all.filter((i) => i !== id) : [...all, id])),
  };
}

type Pick = ReturnType<typeof usePicking>;
// Tapping picks an item. The corner button opens it.
function PickGrid({ items, pick, offline }: { items: Item[]; pick: Pick; offline: boolean }) {
  return (
    <>
      {!offline && pick.head()}
      <div className="grid cols3">
        {items.map((item) => (
          <div className="cell" key={item.id}>
            <Tile item={item} picking={!offline} picked={pick.picked.includes(item.id)} caption={false} note={inWords(suggestedFor(item))}
              onClick={() => (offline ? void (location.hash = `#/item/${item.id}`) : pick.toggle(item.id))} />
            {!offline && <a className="open" href={`#/item/${item.id}`} aria-label="Look closer"><Icon name="expand" /></a>}
          </div>
        ))}
      </div>
      {!offline && pick.bar}
      {pick.sheet}
    </>
  );
}

export function ReviewPage(props: Shared) {
  const { offline, helper } = props;
  const items = waitingForReview(props.closet);
  const suggested = items.some((i) => Object.keys(suggestedFor(i)).length);
  const pick = usePicking(props, items, 'review');
  return (
    <>
      <h1><span>Review</span><small>{items.length}</small></h1>
      {props.panel}
      {items.length ? (
        <>
          <p className="hint pad">First, tap photos of the same piece and choose Same item. Then tap items that match and choose Details to set their type.{suggested && ' If what Claude suggests under a photo is right, tap the photo and choose Accept.'}</p>
          {helper.left > 0 && <p className="hint pad" role="status">Claude is looking at {plural(helper.left, 'photo')}…</p>}
          {helper.problem && !offline && <p className="pad notice" role="status">No suggestions right now. {helper.problem} <button className="word" onClick={helper.retry}>Try again</button></p>}
          <PickGrid items={items} pick={pick} offline={offline} />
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
        : <div className="empty"><p>Nothing is archived. Items you put away show up here with all their photos and details.</p></div>}
    </>
  );
}

const missingLabel = (f: Field) => `No ${LABEL[f].toLowerCase()}`;

function FilterSheet({ items, view, setView, close }: { items: Item[]; view: View; setView: (v: View) => void; close: () => void }) {
  const n = items.filter((i) => matches(i, view)).length;
  const choice = (label: string, on: boolean, count: number, press: () => void, swatch?: ReactNode) => (
    <button key={label} className="choice" aria-pressed={on} disabled={!count && !on} aria-label={`${label}, ${plural(count, 'item')}`} onClick={press}>
      {swatch}{label}<small>{count}</small></button>
  );
  return (
    <Sheet heading="Filter" close={close} foot={
      <div className="pair"><button disabled={!filtersOn(view)} onClick={() => setView({ ...EVERYTHING, text: view.text, group: view.group })}>Clear</button>
        <button className="main" onClick={close}>Show {plural(n, 'item')}</button></div>
    }>
      {FACETS.map((f) => {
        const list = options(items, view, f);
        return list.length > 0 && (
          <div key={f}><h3>{LABEL[f]}</h3><div className="choices" role="group" aria-label={LABEL[f]}>
            {list.map(({ value, count }) => choice(value, view[f].includes(value), count, () => setView({ ...view, [f]: flip(view[f], value) }),
              f === 'color' && <Swatch color={value} />))}
          </div></div>
        );
      })}
      <h3>Missing details</h3>
      <div className="choices" role="group" aria-label="Missing details">
        {CAN_MISS.map((f) => choice(missingLabel(f), view.missing.includes(f), missingCount(items, view, f), () => setView({ ...view, missing: flip(view.missing, f) })))}
      </div>
    </Sheet>
  );
}

// Search, filters, and the clothes themselves. Used by the closet, and for choosing items for outfits and trips.
export function Browser({ items, view, setView, bar, extra, picked, onTap }: {
  items: Item[]; view: View; setView: (v: View) => void; bar?: ReactNode; extra?: ReactNode; picked?: string[]; onTap: (id: string) => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const cols = usePinch();
  const shown = items.filter((i) => matches(i, view));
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
          <button type="button" className={`filter${on ? ' on' : ''}`} aria-label={on ? `Filter, ${on} on` : 'Filter'} onClick={() => setFiltering(true)}><Icon name="filter" />Filter{on > 0 && ` ${on}`}</button>
          {extra}
        </form>
      )}
      <div className="chips" role="group" aria-label="Kind of clothing">
        <button aria-pressed={!view.group} onClick={() => setView({ ...view, group: null })}>All</button>
        {names.filter((g) => g === view.group || items.some((i) => groupOf(i) === g)).map((g) => (
          <button key={g} aria-pressed={view.group === g} onClick={() => setView({ ...view, group: g })}>{g}</button>
        ))}
      </div>
      {on > 0 && (
        <div className="chips" role="group" aria-label="Filters in use">
          {FACETS.flatMap((f) => view[f].map((x) => chip(f === 'size' ? `Size ${x}` : f === 'pattern' && x === 'Other' ? 'Other pattern' : x, () => setView({ ...view, [f]: flip(view[f], x) }))))}
          {view.missing.map((f) => chip(missingLabel(f), () => setView({ ...view, missing: flip(view.missing, f) })))}
        </div>
      )}
      <p className="found" aria-live="polite">{narrowed(view) && `${shown.length} of ${plural(items.length, 'item')}`}</p>
      {!shown.length && <div className="empty"><p>Nothing in your closet matches.</p><button className="main" onClick={() => setView(EVERYTHING)}>Show everything</button></div>}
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
      {filtering && <FilterSheet items={items} view={view} setView={setView} close={() => setFiltering(false)} />}
    </>
  );
}

export const inCloset = (closet: Closet) => closet.items.filter((i) => i.type && !i.archived);

export function ClosetPage(props: Shared) {
  const { closet, offline, view, setView } = props;
  const [selecting, setSelecting] = useState(false);
  const typed = inCloset(closet);
  const waiting = waitingForReview(closet).length;
  const pick = usePicking(props, typed.filter((i) => matches(i, view)), 'closet');
  const picking = selecting && !offline && typed.length > 0;
  return (
    <>
      <h1><span>Closet</span><small aria-label={plural(typed.length, 'item')}>{typed.length}</small></h1>
      {props.panel}
      {waiting > 0 && !picking && <a className="banner" href="#/review"><span><b>{plural(waiting, 'new item')}</b> to review</span><Icon name="right" /></a>}
      {typed.length > 0 && (
        <Browser items={typed} view={view} setView={setView} bar={picking && pick.head(() => setSelecting(false))} picked={picking ? pick.picked : undefined}
          extra={!offline && <button type="button" className="filter" onClick={() => setSelecting(true)}>Select</button>}
          onTap={(id) => (picking ? pick.toggle(id) : void (location.hash = `#/item/${id}`))} />
      )}
      {!typed.length && !waiting && !props.adding && (
        <div className="empty"><p>Your closet is empty.{!offline && ' Choose as many photos as you like, all at once.'}</p>
          {!offline && <button className="main" onClick={() => props.add()}>Add photos</button>}</div>
      )}
      {picking && pick.bar}
      {pick.sheet}
    </>
  );
}
