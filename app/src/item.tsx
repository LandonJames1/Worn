import { useState } from 'react';
import { api, deleteForever } from './api';
import type { Item } from './api';
import { archive } from './closet';
import type { Shared } from './closet';
import { DetailsSheet, LABEL } from './details';
import { FIELDS } from '../../shared/lists';
import { Full, Icon, Sheet, Thumb, message, plural, title } from './ui';

export function ItemPage({ item, reload, say, offline, panel, add }: Shared & { item?: Item }) {
  const [current, setCurrent] = useState(item?.mainPhotoId ?? '');
  const [zoom, setZoom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [versions, setVersions] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!item) return <div className="empty"><p>That item is no longer here.</p><a className="main" href="#/">Go to closet</a></div>;

  const home = item.archived ? '#/archive' : item.type ? '#/' : '#/review';
  // After a photo is replaced, keep showing the one that took its place.
  const photo = item.photos.find((p) => p.id === current || p.earlier.some((e) => e.id === current))
    ?? item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];
  const many = item.photos.length > 1;
  const main = photo.id === item.mainPhotoId;
  const label = photo.kind === 'label';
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

  return (
    <>
      <button className="stage hero" aria-label="Open full size photo" onClick={() => setZoom(true)}>
        <Thumb key={photo.id} photo={photo} />{label && <span className="tag">Label</span>}</button>
      {many && (
        <div className="strip" role="group" aria-label="Photos">
          {item.photos.map((p, i) => (
            <button key={p.id} className="stage" aria-pressed={p.id === photo.id}
              aria-label={`Photo ${i + 1}${p.id === item.mainPhotoId ? ', main' : ''}${p.kind === 'label' ? ', label' : ''}`}
              onClick={() => setCurrent(p.id)}><Thumb photo={p} /></button>
          ))}
        </div>
      )}
      {panel}
      <div className="pad item">
        <h1 className="name">{title(item)}</h1>
        <dl>{FIELDS.map((f) => <div key={f}><dt>{LABEL[f]}</dt><dd className={item[f] ? '' : 'none'}>{item[f] ?? 'Not added'}</dd></div>)}</dl>
        {canChange && (
          <>
            <div className="row">
              <button className="main wide" onClick={() => setEditing(true)}>Edit details</button>
              <button disabled={busy} onClick={() => add({ itemId: item.id, kind: 'garment' })}>Add photos</button>
              <button disabled={busy} onClick={() => add({ itemId: item.id, kind: 'label' })}>Add label photo</button>
            </div>
            <h2>This photo</h2>
            <div className="row">
              {!main && !label && <button disabled={busy} onClick={() => change(`/photos/${photo.id}/main`, {}, 'Main photo changed')}>Make main photo</button>}
              <button disabled={busy} onClick={() => add({ replaces: photo.id })}>Replace photo</button>
              {photo.earlier.length > 0 && <button disabled={busy} onClick={() => setVersions(true)}>Earlier photos</button>}
              {label
                ? <button disabled={busy} onClick={() => change(`/photos/${photo.id}/kind`, { kind: 'garment' }, 'No longer marked as a label')}>Not a label</button>
                : otherGarment && <button disabled={busy} onClick={() => change(`/photos/${photo.id}/kind`, { kind: 'label' }, 'Marked as a label')}>Mark as label</button>}
              {many && <button disabled={busy} onClick={() => change(`/photos/${photo.id}/split`, {}, 'Photo moved to its own item')}>Split out</button>}
              {many && <button className="danger" disabled={busy} onClick={() => remove({ photoIds: [photo.id] },
                photo.earlier.length ? `Delete this photo and the ${plural(photo.earlier.length, 'earlier photo')} it replaced?` : 'Delete this photo?', false)}>Delete photo</button>}
            </div>
          </>
        )}
        {!offline && (
          <>
            <h2>Item</h2>
            <div className="row">
              {item.archived
                ? <button className="main" disabled={busy} onClick={() => putAway(false)}>Restore item</button>
                : <button disabled={busy} onClick={() => putAway(true)}>Archive item</button>}
              <button className="danger" disabled={busy} onClick={() => remove({ itemIds: [item.id] },
                many ? `Delete this item and all ${item.photos.length} photos?` : 'Delete this item and its photo?', true)}>Delete item</button>
            </div>
          </>
        )}
      </div>
      {zoom && <button className="zoom" aria-label="Close photo" onClick={() => setZoom(false)}><Full photo={photo} /><span className="square"><Icon name="x" /></span></button>}
      {versions && (
        <Sheet heading="Earlier photos" close={() => setVersions(false)}>
          <p className="hint">Going back to one keeps the photo you have now in this list.</p>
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
