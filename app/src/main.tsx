import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { GROUPS } from '../../shared/lists';
import { api, deleteForever, isSignedIn, signIn, signOut, whenSignedOut } from './api';
import type { Closet, Item } from './api';
import { DetailsSheet } from './details';
import { runUploads } from './upload';
import type { Upload } from './upload';
import { Full, Icon, Thumb, Tile, message, plural, title } from './ui';
import './style.css';

declare const __APP_NAME__: string;
declare const __VERSION__: string;
let uploading = false;
const mb = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const COLS_KEY = `worn-columns:${import.meta.env.BASE_URL}`;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => { setHash(location.hash); scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return hash;
}

function SignIn({ done }: { done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="sign-in" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setBusy(true);
      setError('');
      try {
        await signIn(String(f.get('email')).trim(), String(f.get('password')));
        done();
      } catch (err) {
        setError(message(err));
        setBusy(false);
      }
    }}>
      <h1>{__APP_NAME__}</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="main" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

type Toast = { text: string; undoId?: string };
type Shared = { closet: Closet; reload: () => Promise<void>; say: (t: Toast) => void };

// Picking items, and the actions for what is picked. Used by both the closet and the review screen.
function usePicking({ closet, reload, say }: Shared) {
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = picked.map((id) => closet.items.find((i) => i.id === id)).filter((i): i is Item => !!i);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  const n = items.length;
  const bar = (
    <div className="actions" role="toolbar" aria-label="Actions for selected items">
      <button className="danger" disabled={!n || busy} onClick={() => {
        const photos = items.reduce((sum, i) => sum + i.photos.length, 0);
        if (!confirm(`Delete ${plural(n, 'item')} (${plural(photos, 'photo')})? This cannot be undone.`)) return;
        void act(async () => { await deleteForever({ itemIds: items.map((i) => i.id) }); setPicked([]); await reload(); });
      }}>Delete</button>
      <button disabled={n < 2 || busy} onClick={() => act(async () => {
        const { undoId } = await api<{ undoId: string }>('/items/group', { itemIds: items.map((i) => i.id) });
        setPicked([]);
        await reload();
        say({ text: `${n} items are now one`, undoId });
      })}>Same item</button>
      <button className="main" disabled={!n || busy} onClick={() => setEditing(true)}>Details{n ? ` (${n})` : ''}</button>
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
  return {
    picked, setPicked, bar, sheet,
    toggle: (id: string) => setPicked((all) => (all.includes(id) ? all.filter((i) => i !== id) : [...all, id])),
  };
}

function ReviewPage(props: Shared & { panel: ReactNode; add: () => void }) {
  const items = props.closet.items.filter((i) => !i.type);
  const pick = usePicking(props);
  const all = items.length > 0 && items.every((i) => pick.picked.includes(i.id));
  return (
    <>
      <div className="top">
        <a className="back" href="#/"><Icon name="left" />Closet</a><span className="gap" />
        {items.length > 0 && <button className="word" onClick={() => pick.setPicked(all ? [] : items.map((i) => i.id))}>{all ? 'Select none' : 'Select all'}</button>}
        <button className="square" aria-label="Add photos" onClick={props.add}><Icon name="plus" /></button>
      </div>
      <h1 className="mid"><span>Needs review</span><small>{items.length}</small></h1>
      {props.panel}
      {items.length ? (
        <>
          <p className="hint pad">First, tap photos of the same piece and choose Same item. Then tap items that match and choose Details to set their type.</p>
          <div className="grid" data-cols="3">
            {items.map((item) => (
              <div className="cell" key={item.id}>
                <Tile item={item} picking picked={pick.picked.includes(item.id)} caption={false} onClick={() => pick.toggle(item.id)} />
                <a className="open" href={`#/item/${item.id}`} aria-label="Look closer"><Icon name="expand" /></a>
              </div>
            ))}
          </div>
          {pick.bar}
        </>
      ) : !uploading && <div className="empty"><p>Everything has a type.</p><a className="main" href="#/">Go to closet</a></div>}
      {pick.sheet}
    </>
  );
}

function ClosetPage(props: Shared & { panel: ReactNode; add: () => void }) {
  const { closet, say } = props;
  const [picking, setPicking] = useState(false);
  const [cols, setCols] = useState(() => Number(localStorage.getItem(COLS_KEY)) || 4);
  const pick = usePicking(props);
  const typed = closet.items.filter((i) => i.type);
  const waiting = closet.items.length - typed.length;
  const sections = Object.entries(GROUPS)
    .map(([name, types]) => ({ name, items: typed.filter((i) => (types as readonly string[]).includes(i.type!)) }))
    .filter((s) => s.items.length);
  return (
    <>
      <div className="top">
        <span className="gap" />
        {typed.length > 0 && <button className="word" onClick={() => { setPicking(!picking); pick.setPicked([]); }}>{picking ? 'Cancel' : 'Select'}</button>}
        {!picking && <button className="square" aria-label="Add photos" onClick={props.add}><Icon name="plus" /></button>}
      </div>
      <h1><span>Closet</span><small aria-label={plural(typed.length, 'item')}>{typed.length}</small></h1>
      {props.panel}
      {waiting > 0 && !picking && <a className="banner" href="#/review"><span><b>{plural(waiting, 'new item')}</b> to review</span><Icon name="right" /></a>}
      {typed.length > 0 && (
        <div className="tools">
          <span>Items per row</span>
          <div className="segments" role="group" aria-label="Items per row">
            {[2, 3, 4].map((n) => (
              <button key={n} aria-pressed={cols === n} onClick={() => { setCols(n); localStorage.setItem(COLS_KEY, String(n)); }}>{n}</button>
            ))}
          </div>
        </div>
      )}
      {!closet.items.length && !uploading && (
        <div className="empty"><p>Your closet is empty. Choose as many photos as you like, all at once.</p><button className="main" onClick={props.add}>Add photos</button></div>
      )}
      {sections.map(({ name, items }, s) => (
        <section key={name}>
          <h2 className="section"><span>{name}</span><small>{items.length}</small></h2>
          <div className="grid" data-cols={cols}>
            {items.map((item, i) => (
              <Tile key={item.id} item={item} lead={cols === 2 && s === 0 && i === 0 && items.length % 2 === 1} caption={cols < 4}
                picking={picking} picked={pick.picked.includes(item.id)}
                onClick={() => (picking ? pick.toggle(item.id) : void (location.hash = `#/item/${item.id}`))} />
            ))}
          </div>
        </section>
      ))}
      <footer>
        <p>Photo storage: {mb(closet.storage.used)} of {mb(closet.storage.limit)}</p>
        <p>Version: {__VERSION__}</p>
        <button className="word" onClick={async () => { try { await signOut(); } catch (e) { say({ text: message(e) }); } }}>Sign out</button>
      </footer>
      {picking && pick.bar}
      {pick.sheet}
    </>
  );
}

function ItemPage({ item, reload, say }: Shared & { item?: Item }) {
  const [current, setCurrent] = useState(item?.mainPhotoId ?? '');
  const [zoom, setZoom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const home = item && !item.type ? '#/review' : '#/';
  if (!item) return <div className="empty"><p>That item is no longer here.</p><a className="main" href="#/">Go to closet</a></div>;
  const photo = item.photos.find((p) => p.id === current) ?? item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];
  const many = item.photos.length > 1;
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  const remove = (what: Parameters<typeof deleteForever>[0], question: string, last: boolean) => {
    if (!confirm(question)) return;
    void act(async () => {
      await deleteForever(what);
      if (last) location.hash = home;
      await reload();
    });
  };
  const facts: [string, string | null][] = [
    ['Type', item.type], ['Color', item.color], ['Pattern', item.pattern], ['Brand', item.brand], ['Size', item.size], ['Material', item.material]];
  return (
    <>
      <div className="top"><a className="back" href={home}><Icon name="left" />{item.type ? 'Closet' : 'Review'}</a><span className="gap" />
        <button className="word" onClick={() => setEditing(true)}>Edit details</button></div>
      <button className="stage hero" aria-label="Open full size photo" onClick={() => setZoom(true)}><Thumb key={photo.id} photo={photo} /></button>
      {many && (
        <div className="strip" role="group" aria-label="Photos">
          {item.photos.map((p, i) => (
            <button key={p.id} className="stage" aria-pressed={p.id === photo.id} aria-label={`Photo ${i + 1}${p.id === item.mainPhotoId ? ', main' : ''}`}
              onClick={() => setCurrent(p.id)}><Thumb photo={p} /></button>
          ))}
        </div>
      )}
      <div className="pad">
        <h1 className="name">{title(item)}</h1>
        <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v ? '' : 'none'}>{v ?? 'Not added'}</dd></div>)}</dl>
        <div className="row">
          {many && photo.id !== item.mainPhotoId && <button disabled={busy} onClick={() => act(async () => {
            await api(`/photos/${photo.id}/main`, {});
            await reload();
            say({ text: 'Main photo changed' });
          })}>Make main photo</button>}
          {many && <button disabled={busy} onClick={() => act(async () => {
            await api(`/photos/${photo.id}/split`, {});
            await reload();
            say({ text: 'Photo moved to its own item' });
          })}>Split out</button>}
          <button className="danger" disabled={busy} onClick={() => remove({ photoIds: [photo.id] }, many
            ? 'Delete this photo? This cannot be undone.'
            : 'Delete this photo? It is the only one, so the item will be deleted too. This cannot be undone.', !many)}>Delete photo</button>
          {many && <button className="danger" disabled={busy} onClick={() => remove(
            { itemIds: [item.id] }, `Delete this item and all ${item.photos.length} photos? This cannot be undone.`, true)}>Delete item</button>}
        </div>
      </div>
      {zoom && <button className="zoom" aria-label="Close photo" onClick={() => setZoom(false)}><Full id={photo.id} /><span className="square"><Icon name="x" /></span></button>}
      {editing && <DetailsSheet items={[item]} close={() => setEditing(false)} saved={async () => { setEditing(false); await reload(); say({ text: 'Saved' }); }} />}
    </>
  );
}

function App() {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  const [closet, setCloset] = useState<Closet | null>(null);
  const [error, setError] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hash = useHash();
  const reload = useCallback(async () => {
    try {
      setCloset(await api<Closet>('/items'));
      setError('');
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => whenSignedOut(() => { setSignedIn(false); setCloset(null); setError(''); setUploads([]); setToast(null); location.hash = ''; }), []);
  useEffect(() => { if (signedIn) void reload(); }, [signedIn, reload]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undoId ? 10_000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);
  if (!signedIn) return <SignIn done={() => setSignedIn(true)} />;

  const run = async (list: Upload[]) => {
    setRunning(uploading = true);
    await runUploads(list, (key, change) => setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u))));
    uploading = false;
    await reload();
    setRunning(false);
  };
  const failed = uploads.filter((u) => u.status === 'failed');
  const already = uploads.filter((u) => u.status === 'already').length;
  const finished = uploads.filter((u) => u.status === 'done').length + already;
  const panel = uploads.length > 0 && (
    <section className="progress" aria-live="polite">
      <p><b>{finished} of {plural(uploads.length, 'photo')} uploaded</b>{running && <span>Keep the app open</span>}
        {!running && !failed.length && <button className="square" aria-label="Dismiss" onClick={() => setUploads([])}><Icon name="x" /></button>}</p>
      {(running || failed.length > 0) && <progress value={finished} max={uploads.length} />}
      {!running && already > 0 && <p>{already === 1 ? '1 photo was' : `${already} photos were`} already in your closet, so no copy was made.</p>}
      {failed.length > 0 && !running && (
        <>
          <ul>{failed.map((u) => <li key={u.key}>{u.file.name}: {u.error}</li>)}</ul>
          <div className="row"><button className="main" onClick={() => run(failed)}>Retry {failed.length} failed</button>
            <button onClick={() => setUploads((all) => all.filter((u) => u.status !== 'failed'))}>Skip them</button></div>
        </>
      )}
    </section>
  );
  const add = () => {
    if (running || failed.length) setToast({ text: running ? 'Wait for these photos to finish first' : 'Retry or skip the failed photos first' });
    else input.current?.click();
  };
  const id = hash.match(/^#\/item\/([\w-]+)$/)?.[1];
  const shared = closet && { closet, reload, say: setToast };
  return (
    <main>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => {
        const list = [...(e.target.files ?? [])].map((file): Upload => ({ key: crypto.randomUUID(), file, status: 'waiting' }));
        e.target.value = '';
        if (!list.length) return;
        setUploads(list);
        location.hash = '#/review';
        void run(list);
      }} />
      {error && <p className="pad" role="alert">{error} <button className="word" onClick={reload}>Try again</button></p>}
      {!closet && !error && <p className="empty">Opening your closet…</p>}
      {shared && (id ? <ItemPage key={id} {...shared} item={shared.closet.items.find((i) => i.id === id)} />
        : hash === '#/review' ? <ReviewPage {...shared} panel={panel} add={add} />
        : <ClosetPage {...shared} panel={panel} add={add} />)}
      {toast && (
        <div className="toast" role="status"><span>{toast.text}</span>
          {toast.undoId && <button onClick={async () => {
            const undoId = toast.undoId;
            setToast(null);
            try { await api(`/groupings/${undoId}/undo`, {}); await reload(); setToast({ text: 'Undone' }); } catch (e) { setToast({ text: message(e) }); }
          }}>Undo</button>}
        </div>
      )}
    </main>
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // Look for a new version each time the app is opened, and switch to it unless photos are uploading or details are being edited.
  const hadVersion = !!navigator.serviceWorker.controller;
  let updated = false;
  const refresh = () => { if (updated && !uploading && !document.querySelector('dialog[open]')) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { updated = hadVersion; refresh(); });
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
