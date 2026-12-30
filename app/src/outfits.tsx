import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TEXT_LIMIT, groupOfType } from '../../shared/lists';
import { RATINGS } from '../../shared/plans';
import type { Outfit, Rating } from '../../shared/plans';
import { api, deleteForever } from './api';
import type { Closet, Item, Worn } from './api';
import { Browser, askClaude, inCloset } from './closet';
import type { Shared } from './closet';
import { EVERYTHING, flip } from './filter';
import { FitPhotoSheet } from './fitphoto';
import { likelyType, smallCopy } from './suggest';
import { Figure, WornPicture } from './figure';
import { Full, Icon, QuickRow, Sheet, Thumb, Tile, mainPhoto, message, plural, sayDay, title, today } from './ui';

export const find = (closet: Closet, ids: string[]) => ids.map((id) => closet.items.find((i) => i.id === id)).filter((i): i is Item => !!i);
// Top to bottom, the way clothes are worn.
const WORN = ['Layers', 'Tops', 'Bottoms', 'Shoes', 'Accessories', 'Other'];
export const asWorn = (items: Item[]) => [...items].sort((a, b) => WORN.indexOf(groupOfType(likelyType(a)) ?? 'Other') - WORN.indexOf(groupOfType(likelyType(b)) ?? 'Other'));

// A new outfit needs a name. Outfits from before 2026-12-29 may not have one.
export const outfitName = (outfit: Outfit) => outfit.name || 'Unnamed outfit';

export function OutfitCard({ outfit, closet, picking, picked, onClick }: { outfit: Outfit; closet: Closet; picking?: boolean; picked?: boolean; onClick: () => void }) {
  const items = asWorn(find(closet, outfit.itemIds));
  const name = outfitName(outfit);
  return (
    <button className="tile" aria-pressed={picking ? !!picked : undefined} aria-label={`${name}, ${plural(items.length, 'item')}`} onClick={onClick}>
      <span className="stage">
        <Figure items={items} />
        {picking && <span className="tick"><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>}
      </span>
      <span className="caption"><b>{name}</b><span>{plural(items.length, 'item')}</span></span>
    </button>
  );
}

// Choosing clothes for an outfit or a trip.
export function Chooser({ heading, closet, start, least = 0, header, worn, save, cancel, say }: {
  heading: string; closet: Closet; start: string[]; least?: number; header?: ReactNode; worn?: boolean; save: (ids: string[]) => Promise<void>; cancel: string; say: Shared['say'];
}) {
  const [ids, setIds] = useState(start);
  const [view, setView] = useState(EVERYTHING);
  const [busy, setBusy] = useState(false);
  const chosen = find(closet, ids);
  const choices = [...inCloset(closet), ...closet.items.filter((i) => i.archived && i.type && start.includes(i.id))];
  return (
    <>
      <h1 className="mid"><span>{heading}</span></h1>
      {header}
      {chosen.length > 0 && (
        <div className={worn ? 'dressing' : undefined}>
        {worn && <span className="stage"><Figure items={asWorn(chosen)} /></span>}
        <div className="strip chosen" role="group" aria-label="Chosen">
          {chosen.map((i) => <button key={i.id} className="stage" aria-label={`Remove ${title(i)}`} onClick={() => setIds(flip(ids, i.id))}><Thumb key={mainPhoto(i).id} photo={mainPhoto(i)} /></button>)}
        </div>
        </div>
      )}
      {choices.length
        ? <Browser items={choices} view={view} setView={setView} picked={ids} onTap={(id) => setIds(flip(ids, id))} />
        : <div className="empty"><p>Your closet is empty.</p></div>}
      <div className="actions" role="toolbar" aria-label="Save or cancel">
        <a className="button" href={cancel}>Cancel</a>
        <button className="main" disabled={busy || chosen.length < least} onClick={async () => {
          setBusy(true);
          try { await save(chosen.map((i) => i.id)); } catch (e) { say({ text: message(e) }); setBusy(false); }
        }}>{busy ? 'Saving…' : `Save (${chosen.length})`}</button>
      </div>
    </>
  );
}

// Outfits, ideas, and trips share one page, with a switch between them.
const PLANS = { outfits: 'Outfits', ideas: 'Ideas', trips: 'Trips' };
export const PlansHead = ({ closet, on }: { closet: Closet; on: 'outfits' | 'ideas' | 'trips' }) => (
  <>
    <h1><span>Outfits</span></h1>
    <div className="switch" role="group" aria-label="Outfits, ideas, or trips">
      {(['outfits', 'ideas', 'trips'] as const).map((k) => (
        <a key={k} href={`#/${k}`} aria-label={`${PLANS[k]}, ${closet[k].length}`} aria-current={on === k ? 'true' : undefined}>{PLANS[k]}<small>{closet[k].length}</small></a>
      ))}
    </div>
  </>
);

export function OutfitsPage({ closet, offline, chat, say }: Shared) {
  return (
    <>
      <PlansHead closet={closet} on="outfits" />
      {!offline && <div className="finder"><a className="main wide" href="#/outfit/new">New outfit</a>
        {closet.ai?.ready && <button className="filter wide" onClick={() => askClaude({ chat, say }, TODAY)}>Today’s outfit</button>}</div>}
      {closet.outfits.length
        ? <div className="grid cols2">{closet.outfits.map((o) => <OutfitCard key={o.id} outfit={o} closet={closet} onClick={() => { location.hash = `#/outfit/${o.id}`; }} />)}</div>
        : <div className="empty"><p>No outfits yet.</p></div>}
    </>
  );
}

export function OutfitEditor({ outfit, ...props }: Shared & { outfit?: Outfit }) {
  const [name, setName] = useState(outfit?.name ?? '');
  const [id] = useState(() => outfit?.id ?? crypto.randomUUID());
  const box = useRef<HTMLInputElement>(null);
  return (
    <Chooser heading={outfit ? 'Edit outfit' : 'New outfit'} closet={props.closet} start={outfit?.itemIds ?? []} least={1} worn say={props.say}
      cancel={outfit ? `#/outfit/${outfit.id}` : '#/outfits'}
      header={<label className="pad">Name<input ref={box} required value={name} maxLength={TEXT_LIMIT} autoComplete="off" autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /></label>}
      save={async (itemIds) => {
        if (!name.trim()) {
          box.current!.focus();
          throw new Error('Name this outfit');
        }
        await api('/outfits/save', { id, name, itemIds });
        await props.reload();
        location.replace(`#/outfit/${id}`);
        props.say({ text: 'Outfit saved' });
      }} />
  );
}

export const TODAY = 'What should I wear today? Pick 2 or 3 outfits.';
const saveWear = ({ id, outfitId, wornOn, rating }: Pick<Worn, 'id' | 'outfitId' | 'wornOn' | 'rating'>) => api('/wears/save', { id, outfitId, wornOn, rating });
// One tap. How they liked it is optional and comes after.
export const woreToday = (outfitId: string) => saveWear({ id: crypto.randomUUID(), outfitId, wornOn: today(), rating: null });

const Ratings = ({ value, disabled, pick }: { value: Rating | null; disabled?: boolean; pick: (r: Rating | null) => void }) => (
  <div className="choices rate" role="group" aria-label="How it was">
    {(Object.keys(RATINGS) as Rating[]).map((r) => <button key={r} className="choice" aria-pressed={value === r} disabled={disabled} onClick={() => pick(value === r ? null : r)}>{RATINGS[r]}</button>)}
  </div>
);

function WearSheet({ wear, close, reload, say, chat, closet, addPhoto }: { wear: Worn; close: () => void; addPhoto: () => void } & Pick<Shared, 'reload' | 'say' | 'chat' | 'closet'>) {
  const [wornOn, setWornOn] = useState(wear.wornOn);
  const [rating, setRating] = useState(wear.rating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await reload();
      close();
      say({ text: done });
    } catch (e) { setError(message(e)); setBusy(false); }
  };
  return (
    <Sheet heading="Worn" close={close} foot={
      <div className="pair"><button className="danger" disabled={busy} onClick={() => { if (confirm(`Remove this day from what you wore?${wear.photo ? ' Its photo of you is deleted too.' : ''}`)) void act(() => api('/wears/delete', { id: wear.id }), 'Removed'); }}>Remove</button>
        <button className="main" disabled={busy || !wornOn || wornOn > today()} onClick={() => void act(() => saveWear({ ...wear, wornOn, rating }), 'Saved')}>{busy ? 'Saving…' : 'Save'}</button></div>
    }>
      {error && <p role="alert">{error}</p>}
      <label>Day<input type="date" value={wornOn} max={today()} onChange={(e) => setWornOn(e.target.value)} /></label>
      <Ratings value={rating} disabled={busy} pick={setRating} />
      {wear.photo && <span className="stage"><Full photo={wear.photo} /></span>}
      <div className="options">
        {wear.photo ? (
          <>
            {closet.ai?.ready && <button disabled={busy} onClick={async () => {
              setBusy(true);
              try { askClaude({ chat, say }, 'How does this fit me?', { itemIds: wear.itemIds, photo: await smallCopy(wear.photo!) }); } catch (e) { setError(message(e)); }
              setBusy(false);
            }}>How does this fit?</button>}
            <button className="danger" disabled={busy} onClick={() => { if (confirm('Delete this photo of you? This cannot be undone.')) void act(() => deleteForever({ photoIds: [wear.photo!.id] }), 'Photo deleted'); }}>Delete photo</button>
          </>
        ) : <button disabled={busy} onClick={addPhoto}>Add a photo of you</button>}
      </div>
    </Sheet>
  );
}

export function OutfitPage({ outfit, closet, offline, reload, say, chat }: Shared & { outfit: Outfit }) {
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const addPhoto = (id: string) => { setChanging(null); setAdding(id); };
  const wears = closet.wears.filter((w) => w.outfitId === outfit.id);
  const now = wears.find((w) => w.wornOn === today());
  const change = wears.find((w) => w.id === changing);
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await work();
      await reload();
      if (done) say({ text: done });
    } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  const items = asWorn(find(closet, outfit.itemIds));
  const trips = closet.trips.filter((t) => t.outfitIds.includes(outfit.id)).length;
  return (
    <>
      <h1 className="mid"><span>{outfitName(outfit)}</span></h1>
      {!offline && <QuickRow busy={busy} actions={[
        now ? { name: 'Worn today', icon: 'check', run: () => setChanging(now.id) }
          : { name: 'Wore this', icon: 'check', run: () => void act(() => woreToday(outfit.id), 'Marked as worn today') },
        { name: 'Edit', icon: 'edit', run: () => { location.hash = `#/outfit/${outfit.id}/edit`; } },
        { name: 'Delete', icon: 'trash', danger: true, run: async () => {
          if (!confirm(`Delete this outfit?${trips ? ` It will also be removed from ${plural(trips, 'trip')}.` : ''} ${wears.some((w) => w.photo) ? ' Photos of you in it are deleted too.' : ''} Your clothes stay in the closet.`)) return;
          setBusy(true);
          try {
            await api('/outfits/delete', { id: outfit.id });
            location.hash = '#/outfits';
            await reload();
          } catch (e) { say({ text: message(e) }); setBusy(false); }
        } },
      ]} />}
      {now && !offline && <div className="pad"><Ratings value={now.rating} disabled={busy} pick={(rating) => void act(() => saveWear({ ...now, rating }))} />
        {!now.photo && <button className="ready plainly" disabled={busy} onClick={() => addPhoto(now.id)}>Add a photo of you</button>}</div>}
      {items.length > 0 && (
        <div className="worn">
          <WornPicture items={items} />
        </div>
      )}
      <div className="grid cols2">
        {items.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}
      </div>
      {!items.length && <div className="empty"><p>The items in this outfit were deleted.</p></div>}
      {wears.length > 0 && (
        <section aria-label="Worn"><h2 className="section"><span>Worn</span><small>{wears.length}</small></h2>
          <div className="sets pad">
            {wears.map((w) => <button key={w.id} className="set" disabled={offline || busy} onClick={() => setChanging(w.id)}>{w.photo && <span className="stage"><Thumb photo={w.photo} /></span>}<span className="name">{sayDay(w.wornOn)}</span>{w.rating && <span className="value">{RATINGS[w.rating]}</span>}<Icon name="right" /></button>)}
          </div></section>
      )}
      {change && !offline && <WearSheet key={change.id} wear={change} close={() => setChanging(null)} reload={reload} say={say} chat={chat} closet={closet} addPhoto={() => addPhoto(change.id)} />}
      {adding && !offline && <FitPhotoSheet wearId={adding} close={() => setAdding(null)} saved={async () => { await reload(); const id = adding; setAdding(null); setChanging(id); }} />}
    </>
  );
}
