import { useState } from 'react';
import { GROUPS, TEXT_LIMIT } from '../../shared/lists';
import type { Group } from '../../shared/lists';
import { packingIds } from '../../shared/plans';
import type { Trip } from '../../shared/plans';
import { api } from './api';
import type { Closet } from './api';
import type { Shared } from './closet';
import { flip, groupOf } from './filter';
import { Chooser, OutfitCard, find } from './outfits';
import { Icon, QuickRow, Sheet, Thumb, mainPhoto, message, plural, title } from './ui';

const day = (d: string) => new Date(`${d}T12:00`);
const today = () => new Date().toLocaleDateString('en-CA');
export function dates({ startDate: a, endDate: b }: Trip) {
  const f = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (a && b) return a === b ? f.format(day(a)) : f.formatRange(day(a), day(b));
  return a ? `From ${f.format(day(a))}` : b ? `Until ${f.format(day(b))}` : 'No dates yet';
}
const packing = (trip: Trip, closet: Closet) => find(closet, packingIds(trip, closet.outfits));
const packedCount = (trip: Trip, closet: Closet) => packing(trip, closet).filter((i) => trip.packedIds.includes(i.id)).length;

const details = ({ id, destination, startDate, endDate, outfitIds, itemIds }: Omit<Trip, 'createdAt' | 'packedIds'>) => ({ id, destination, startDate, endDate, outfitIds, itemIds });

function TripSheet({ trip, close, reload }: { trip?: Trip; close: () => void; reload: () => Promise<void> }) {
  const [form, setForm] = useState({ destination: trip?.destination ?? '', startDate: trip?.startDate ?? '', endDate: trip?.endDate ?? '' });
  const [id] = useState(() => trip?.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const wrong = !!form.startDate && !!form.endDate && form.endDate < form.startDate;
  return (
    <Sheet heading={trip ? 'Edit trip' : 'New trip'} close={close} foot={
      <button className="main" disabled={busy || !form.destination.trim() || wrong} onClick={async () => {
        setBusy(true);
        try {
          await api('/trips/save', details({ id, destination: form.destination, startDate: form.startDate || null, endDate: form.endDate || null, outfitIds: trip?.outfitIds ?? [], itemIds: trip?.itemIds ?? [] }));
          await reload();
          close();
          location.hash = `#/trip/${id}`;
        } catch (e) { setError(message(e)); setBusy(false); }
      }}>{busy ? 'Saving…' : 'Save'}</button>
    }>
      {(error || wrong) && <p role="alert">{wrong ? 'The last day is before the first day.' : error}</p>}
      <label>Destination<input value={form.destination} maxLength={TEXT_LIMIT} autoComplete="off" autoCapitalize="words" onChange={(e) => setForm({ ...form, destination: e.target.value })} /></label>
      <label>First day<input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
      <label>Last day<input type="date" value={form.endDate} min={form.startDate || undefined} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></label>
    </Sheet>
  );
}

export function TripsPage({ closet, offline, reload }: Shared) {
  const [adding, setAdding] = useState(false);
  const now = today();
  const last = (t: Trip) => t.endDate ?? t.startDate;
  const past = closet.trips.filter((t) => last(t) && last(t)! < now).sort((a, b) => last(b)!.localeCompare(last(a)!));
  const coming = closet.trips.filter((t) => !past.includes(t)).sort((a, b) => (a.startDate ?? last(a) ?? '9').localeCompare(b.startDate ?? last(b) ?? '9'));
  const list = (trips: Trip[]) => trips.map((t) => {
    const total = packing(t, closet).length;
    return (
      <a key={t.id} className="card" href={`#/trip/${t.id}`}>
        <b>{t.destination}</b><span>{dates(t)}</span>
        <span>{total ? `${packedCount(t, closet)} of ${total} packed` : 'Nothing to pack yet'}</span>
      </a>
    );
  });
  return (
    <>
      <h1><span>Trips</span><small>{closet.trips.length}</small></h1>
      {!offline && <div className="finder"><button className="main wide" onClick={() => setAdding(true)}>New trip</button></div>}
      <div className="cards">{list(coming)}</div>
      {past.length > 0 && <><h2 className="section"><span>Past</span><small>{past.length}</small></h2><div className="cards">{list(past)}</div></>}
      {!closet.trips.length && <div className="empty"><p>No trips yet. Add one, choose outfits and items, and get a packing list.</p></div>}
      {adding && <TripSheet close={() => setAdding(false)} reload={reload} />}
    </>
  );
}

export function TripPage(props: Shared & { trip: Trip }) {
  const { trip, closet, offline, reload, say, update } = props;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = packing(trip, closet);
  const outfits = closet.outfits.filter((o) => trip.outfitIds.includes(o.id));

  // Ticks right away, then saves. If saving fails, the tick goes back.
  const pack = async (itemId: string, packed: boolean) => {
    const set = (on: boolean) => update((c) => ({ ...c, trips: c.trips.map((t) => (t.id !== trip.id ? t
      : { ...t, packedIds: on ? [...new Set([...t.packedIds, itemId])] : t.packedIds.filter((i) => i !== itemId) })) }));
    set(packed);
    try { await api('/trips/pack', { id: trip.id, itemId, packed }); } catch (e) { set(!packed); say({ text: message(e) }); }
  };

  return (
    <>
      <h1 className="mid"><span>{trip.destination}</span></h1>
      <p className="pad hint">{dates(trip)}</p>
      {!offline && <QuickRow busy={busy} actions={[
        { name: 'Outfits', icon: 'outfits', run: () => { location.hash = `#/trip/${trip.id}/outfits`; } },
        { name: 'Items', icon: 'closet', run: () => { location.hash = `#/trip/${trip.id}/items`; } },
        { name: 'Edit', icon: 'edit', run: () => setEditing(true) },
        { name: 'Delete', icon: 'trash', danger: true, run: async () => {
          if (!confirm('Delete this trip and its packing list? Your clothes and outfits stay.')) return;
          setBusy(true);
          try {
            await api('/trips/delete', { id: trip.id });
            location.hash = '#/trips';
            await reload();
          } catch (e) { say({ text: message(e) }); setBusy(false); }
        } },
      ]} />}
      <h2 className="section"><span>Packing list</span><small>{items.length > 0 && `${packedCount(trip, closet)} of ${items.length}`}</small></h2>
      {!items.length && <div className="empty"><p>Choose outfits or single items to fill this list.</p></div>}
      {(Object.keys(GROUPS) as Group[]).concat('Other').filter((g, n, all) => all.indexOf(g) === n).map((g) => {
        const list = items.filter((i) => (groupOf(i) ?? 'Other') === g);
        return list.length > 0 && (
          <section key={g} className="pad"><h3>{g}</h3>
            {list.map((i) => (
              <label key={i.id} className="pack">
                <input type="checkbox" checked={trip.packedIds.includes(i.id)} disabled={offline} onChange={(e) => void pack(i.id, e.target.checked)} />
                <span className="box"><Icon name="check" /></span>
                <span className="stage"><Thumb key={mainPhoto(i).id} photo={mainPhoto(i)} /></span>
                <span className="what">{title(i)}{i.archived && <small>Archived</small>}</span>
              </label>
            ))}
          </section>
        );
      })}
      {outfits.length > 0 && (
        <><h2 className="section"><span>Outfits</span><small>{outfits.length}</small></h2>
          <div className="grid cols2">{outfits.map((o) => <OutfitCard key={o.id} outfit={o} closet={closet} onClick={() => { location.hash = `#/outfit/${o.id}`; }} />)}</div></>
      )}
      {editing && <TripSheet trip={trip} close={() => setEditing(false)} reload={reload} />}
    </>
  );
}

export function TripItems({ trip, closet, reload, say }: Shared & { trip: Trip }) {
  return (
    <Chooser heading="Single items" closet={closet} start={trip.itemIds} say={say} cancel={`#/trip/${trip.id}`} save={async (itemIds) => {
      await api('/trips/save', { ...details(trip), itemIds });
      await reload();
      location.replace(`#/trip/${trip.id}`);
    }} />
  );
}

export function TripOutfits({ trip, closet, reload, say }: Shared & { trip: Trip }) {
  const [ids, setIds] = useState(trip.outfitIds);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1 className="mid"><span>Outfits to pack</span></h1>
      {closet.outfits.length
        ? <div className="grid cols2">{closet.outfits.map((o) => <OutfitCard key={o.id} outfit={o} closet={closet} picking picked={ids.includes(o.id)} onClick={() => setIds(flip(ids, o.id))} />)}</div>
        : <div className="empty"><p>You have no outfits yet.</p><a className="main" href="#/outfit/new">New outfit</a></div>}
      <div className="actions" role="toolbar" aria-label="Save or cancel">
        <a className="button" href={`#/trip/${trip.id}`}>Cancel</a>
        <button className="main" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await api('/trips/save', { ...details(trip), outfitIds: ids });
            await reload();
            location.replace(`#/trip/${trip.id}`);
          } catch (e) { say({ text: message(e) }); setBusy(false); }
        }}>{busy ? 'Saving…' : `Save (${ids.length})`}</button>
      </div>
    </>
  );
}
