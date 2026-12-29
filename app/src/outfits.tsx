import { useState } from 'react';
import type { ReactNode } from 'react';
import { TEXT_LIMIT, groupOfType } from '../../shared/lists';
import type { Outfit } from '../../shared/plans';
import { api } from './api';
import type { Closet, Item } from './api';
import { Browser, inCloset } from './closet';
import type { Shared } from './closet';
import { EVERYTHING, flip } from './filter';
import { likelyType } from './suggest';
import { Figure, JacketButton } from './figure';
import { QuickRow, Thumb, Tile, mainPhoto, message, plural, title } from './ui';

export const find = (closet: Closet, ids: string[]) => ids.map((id) => closet.items.find((i) => i.id === id)).filter((i): i is Item => !!i);
// Top to bottom, the way clothes are worn.
const WORN = ['Layers', 'Tops', 'Bottoms', 'Shoes', 'Accessories', 'Other'];
export const asWorn = (items: Item[]) => [...items].sort((a, b) => WORN.indexOf(groupOfType(likelyType(a)) ?? 'Other') - WORN.indexOf(groupOfType(likelyType(b)) ?? 'Other'));

export function outfitName(outfit: Outfit, closet: Closet) {
  if (outfit.name) return outfit.name;
  const names = asWorn(find(closet, outfit.itemIds)).map((i, n) => (n && !i.name && !title(i).startsWith('T-') ? title(i).toLowerCase().replace('t-shirt', 'T-shirt') : title(i)));
  return names.length > 3 ? `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more` : names.join(', ') || 'Empty outfit';
}

export function OutfitCard({ outfit, closet, picking, picked, onClick }: { outfit: Outfit; closet: Closet; picking?: boolean; picked?: boolean; onClick: () => void }) {
  const items = asWorn(find(closet, outfit.itemIds));
  const name = outfitName(outfit, closet);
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

// Outfits and trips share one page, with a switch between them.
export const PlansHead = ({ closet, on }: { closet: Closet; on: 'outfits' | 'trips' }) => (
  <>
    <h1><span>Outfits</span></h1>
    <div className="switch" role="group" aria-label="Outfits or trips">
      {(['outfits', 'trips'] as const).map((k) => (
        <a key={k} href={`#/${k}`} aria-label={`${k === 'trips' ? 'Trips' : 'Outfits'}, ${closet[k].length}`} aria-current={on === k ? 'true' : undefined}>{k === 'trips' ? 'Trips' : 'Outfits'}<small>{closet[k].length}</small></a>
      ))}
    </div>
  </>
);

export function OutfitsPage({ closet, offline }: Shared) {
  return (
    <>
      <PlansHead closet={closet} on="outfits" />
      {!offline && <div className="finder"><a className="main wide" href="#/outfit/new">New outfit</a></div>}
      {closet.outfits.length
        ? <div className="grid cols2">{closet.outfits.map((o) => <OutfitCard key={o.id} outfit={o} closet={closet} onClick={() => { location.hash = `#/outfit/${o.id}`; }} />)}</div>
        : <div className="empty"><p>No outfits yet.</p></div>}
    </>
  );
}

export function OutfitEditor({ outfit, ...props }: Shared & { outfit?: Outfit }) {
  const [name, setName] = useState(outfit?.name ?? '');
  const [id] = useState(() => outfit?.id ?? crypto.randomUUID());
  return (
    <Chooser heading={outfit ? 'Edit outfit' : 'New outfit'} closet={props.closet} start={outfit?.itemIds ?? []} least={1} worn say={props.say}
      cancel={outfit ? `#/outfit/${outfit.id}` : '#/outfits'}
      header={<label className="pad">Name<input value={name} maxLength={TEXT_LIMIT} autoComplete="off" autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /></label>}
      save={async (itemIds) => {
        await api('/outfits/save', { id, name, itemIds });
        await props.reload();
        location.replace(`#/outfit/${id}`);
        props.say({ text: 'Outfit saved' });
      }} />
  );
}

export function OutfitPage({ outfit, closet, offline, reload, say }: Shared & { outfit: Outfit }) {
  const [busy, setBusy] = useState(false);
  const items = asWorn(find(closet, outfit.itemIds));
  const [jacket, setJacket] = useState(true);
  const trips = closet.trips.filter((t) => t.outfitIds.includes(outfit.id)).length;
  return (
    <>
      <h1 className="mid"><span>{outfitName(outfit, closet)}</span></h1>
      {!offline && <QuickRow busy={busy} actions={[
        { name: 'Edit', icon: 'edit', run: () => { location.hash = `#/outfit/${outfit.id}/edit`; } },
        { name: 'Delete', icon: 'trash', danger: true, run: async () => {
          if (!confirm(`Delete this outfit?${trips ? ` It will also be removed from ${plural(trips, 'trip')}.` : ''} Your clothes stay in the closet.`)) return;
          setBusy(true);
          try {
            await api('/outfits/delete', { id: outfit.id });
            location.hash = '#/outfits';
            await reload();
          } catch (e) { say({ text: message(e) }); setBusy(false); }
        } },
      ]} />}
      {items.length > 0 && (
        <div className="worn">
          <JacketButton items={items} on={jacket} set={setJacket} />
          <span className="stage" role="img" aria-label="Outfit"><Figure items={items} jacket={jacket} /></span>
        </div>
      )}
      <div className="grid cols2">
        {items.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}
      </div>
      {!items.length && <div className="empty"><p>The items in this outfit were deleted.</p></div>}
    </>
  );
}
