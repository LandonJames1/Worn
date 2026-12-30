import { useState } from 'react';
import { api, deleteForever } from './api';
import type { Item } from './api';
import { archive, askClaude, usedIn } from './closet';
import type { Shared } from './closet';
import { DetailsSheet, LABEL } from './details';
import { acceptSuggestions, inWords, likelyType, suggestedFor } from './suggest';
import { canOpen } from '../../shared/figure';
import { FIELDS, applies, sayFit } from '../../shared/lists';
import { Full, Icon, QuickRow, Sheet, Thumb, message, plural, sayDay, title } from './ui';
import type { Quick } from './ui';

export function ItemPage({ item, closet, reload, say, offline, panel, add, helper, chat }: Shared & { item?: Item }) {
  const [current, setCurrent] = useState(item?.mainPhotoId ?? '');
  const [zoom, setZoom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [versions, setVersions] = useState(false);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!item) return <div className="empty"><p>That item is no longer here.</p><a className="main" href="#/">Go to closet</a></div>;

  const home = item.archived ? '#/archive' : item.type ? '#/' : '#/review';
  // After a photo is replaced, keep showing the one that took its place.
  const photo = item.photos.find((p) => p.id === current || p.earlier.some((e) => e.id === current))
    ?? item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];
  const many = item.photos.length > 1;
  const main = photo.id === item.mainPhotoId;
  const label = photo.kind === 'label';
  const open = photo.kind === 'open';
  const canChange = !offline && !item.archived;
  const otherGarment = item.photos.some((p) => p.id !== photo.id && p.kind === 'garment');

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  const change = (path: string, body: unknown, done: string) => act(async () => {
    await api(path, body);
    await reload();
    say({ text: done });
  });
  const remove = (what: Parameters<typeof deleteForever>[0], question: string, last: boolean) => {
    if (!confirm(`${question} This cannot be undone.`)) return;
    void act(async () => {
      await deleteForever(what);
      if (last) location.hash = home;
      await reload();
    });
  };
  const putAway = (away: boolean) => act(async () => {
    await archive([item.id], away);
    if (away) location.hash = home;
    await reload();
    say(away ? { text: 'Item archived', undo: () => archive([item.id], false) } : { text: 'Item restored' });
  });

  const removeItem: Quick = { name: 'Delete', icon: 'trash', danger: true, run: () => remove({ itemIds: [item.id] },
    `${many ? `Delete this item and all ${item.photos.length} photos?` : 'Delete this item and its photo?'}${usedIn(closet, [item.id])}`, true) };
  // Every photo action lives in one list. Those below "Add photos" apply to the photo on screen.
  const option = (name: string, run: () => void, danger = false) => (
    <button key={name} className={danger ? 'danger' : ''} disabled={busy} onClick={() => { setManaging(false); run(); }}>{name}</button>
  );

  const offer = canChange ? suggestedFor(item) : {};
  const offered = Object.keys(offer);

  return (
    <>
      <button className="stage hero" aria-label="Open full size photo" onClick={() => setZoom(true)}>
        <Thumb key={photo.id} photo={photo} />{label && <span className="tag">Label</span>}{open && <span className="tag">Open</span>}</button>
      {many && (
        <div className="strip" role="group" aria-label="Photos">
          {item.photos.map((p, i) => (
            <button key={p.id} className="stage" aria-pressed={p.id === photo.id}
              aria-label={`Photo ${i + 1}${p.id === item.mainPhotoId ? ', main' : ''}${p.kind === 'garment' ? '' : `, ${p.kind}`}`}
              onClick={() => setCurrent(p.id)}><Thumb photo={p} /></button>
          ))}
        </div>
      )}
      {panel}
      <h1 className="mid"><span>{title(item)}</span></h1>
      {!offline && <QuickRow busy={busy} actions={item.archived ? [
        { name: 'Restore', icon: 'archive', run: () => void putAway(false) }, removeItem,
      ] : [
        { name: 'Edit', icon: 'edit', run: () => setEditing(true) },
        { name: 'Photos', icon: 'photos', run: () => setManaging(true) },
        { name: 'Archive', icon: 'archive', run: () => void putAway(true) }, removeItem,
      ]} />}
      {canChange && closet.ai?.ready && <div className="pad"><button className="ready plainly" disabled={busy} onClick={() => askClaude({ chat, say }, `Build outfits around my ${item.name || title(item).replace(/^./, (c) => c.toLowerCase())}`, { itemIds: [item.id] })}>Build around this</button></div>}
      {canChange && !!item.toAsk?.length && helper.left > 0 && <p className="hint pad" role="status">Claude is looking at this…</p>}
      {canChange && !!item.toAsk?.length && helper.problem && <p className="pad notice" role="status">No suggestions right now. {helper.problem} <button className="word" onClick={helper.retry}>Try again</button></p>}
      {offered.length > 0 && (
        <div className="offer beside"><p><span>Claude suggests</span>{offer.name && <b>{offer.name}</b>}<b>{inWords(offer)}</b></p>
          <button disabled={busy} onClick={() => act(async () => {
            const undo = await acceptSuggestions([item]);
            await reload();
            say({ text: 'Accepted', undo });
          })}>Accept</button>
          <button className="square plain" aria-label="Dismiss suggestions" disabled={busy} onClick={() => act(async () => {
            await api('/suggestions/dismiss', { itemId: item.id });
            await reload();
          })}><Icon name="x" /></button></div>
      )}
      <dl className="pad">{FIELDS.filter((f) => f !== 'name' && f !== 'spots' && (item[f] || applies(f, item.type))).map((f) => <div key={f}><dt>{LABEL[f]}</dt><dd className={item[f] ? '' : 'none'}>{(f === 'fits' ? sayFit(item) : item[f]) || 'Not added'}</dd></div>)}
        <div><dt>Worn</dt><dd className={item.worn ? '' : 'none'}>{item.worn ? `${plural(item.worn.times, 'time')}, last ${sayDay(item.worn.last).replace('Today', 'today')}` : 'Not yet'}</dd></div></dl>
      {zoom && <button className="zoom" aria-label="Close photo" onClick={() => setZoom(false)}><Full photo={photo} /><span className="square"><Icon name="x" /></span></button>}
      {managing && canChange && (
        <Sheet heading="Photos" close={() => setManaging(false)}>
          <div className="options">
            {option('Add photos', () => add({ itemId: item.id, kind: 'garment' }))}
            {option('Replace this photo', () => add({ replaces: photo.id }))}
            {photo.earlier.length > 0 && option('Go back to an earlier photo', () => setVersions(true))}
            {!main && !label && !open && option('Make this the main photo', () => void change(`/photos/${photo.id}/main`, {}, 'Main photo changed'))}
            {label ? option('This is not a label', () => void change(`/photos/${photo.id}/kind`, { kind: 'garment' }, 'No longer marked as a label'))
              : !open && otherGarment && option('This is a label', () => void change(`/photos/${photo.id}/kind`, { kind: 'label' }, 'Marked as a label'))}
            {open ? option('This is not the open photo', () => void change(`/photos/${photo.id}/kind`, { kind: 'garment' }, 'No longer marked as open'))
              : !label && otherGarment && canOpen(likelyType(item)) && option('This is the open photo', () => void change(`/photos/${photo.id}/kind`, { kind: 'open' }, 'Marked as open'))}
            {many && option('Move to its own item', () => void change(`/photos/${photo.id}/split`, {}, 'Photo moved to its own item'))}
            {many && option('Delete this photo', () => remove({ photoIds: [photo.id] },
              photo.earlier.length ? `Delete this photo and the ${plural(photo.earlier.length, 'earlier photo')} it replaced?` : 'Delete this photo?', false), true)}
          </div>
        </Sheet>
      )}
      {versions && (
        <Sheet heading="Earlier photos" close={() => setVersions(false)}>
          <div className="versions">
            {photo.earlier.map((e) => (
              <div key={e.id}><span className="stage"><Thumb photo={e} /></span>
                <button disabled={busy} onClick={() => { setVersions(false); setCurrent(e.id); void change(`/photos/${e.id}/use`, {}, 'Changed to the earlier photo'); }}>Use this one</button></div>
            ))}
          </div>
        </Sheet>
      )}
      {editing && <DetailsSheet items={[item]} close={() => setEditing(false)} saved={async () => { setEditing(false); await reload(); say({ text: 'Saved' }); }} />}
    </>
  );
}
