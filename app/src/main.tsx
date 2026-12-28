import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, deleteForever, isSignedIn, loadThumb, signIn, signOut, whenSignedOut } from './api';
import type { Closet, Item, Photo } from './api';
import { runUploads } from './upload';
import type { Upload } from './upload';
import './style.css';

declare const __APP_NAME__: string;
declare const __VERSION__: string;
let uploading = false;
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const mb = (n: number) => `${(n / 1024 ** 2).toFixed(1)} MB`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return hash;
}

function Thumb({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = '';
    let gone = false;
    loadThumb(photo).then((b) => {
      if (gone) return;
      url = URL.createObjectURL(b);
      setFailed(false);
      setSrc(url);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [photo.id, photo.thumbUrl]);
  return src ? <img src={src} alt="" /> : <span className="blank">{failed ? 'Could not load' : ''}</span>;
}

function SignIn({ done }: { done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form onSubmit={async (e) => {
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
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function ItemPage({ item, reload }: { item?: Item; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState('');
  const remove = async (what: Parameters<typeof deleteForever>[0], question: string) => {
    if (!confirm(question)) return;
    const last = !!what.itemIds || item?.photos.length === 1;
    setBusy(true);
    setError('');
    try {
      await deleteForever(what);
      if (last) location.hash = '#/';
      await reload();
    } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  if (!item) return <p>Item not found. <a href="#/">Back to closet</a></p>;
  return (
    <>
      <p><a href="#/">Back to closet</a></p>
      <h1>{item.photos.length} {item.photos.length === 1 ? 'photo' : 'photos'}</h1>
      {error && <p role="alert">{error}</p>}
      {full && <button className="full" onClick={() => setFull('')} aria-label="Close photo"><img src={full} alt="" /></button>}
      <div className="grid">
        {item.photos.map((p) => (
          <div key={p.id}>
            <button className="tile" aria-label="Open photo" onClick={async () => {
              setError('');
              try { setFull((await api<{ url: string }>(`/photos/${p.id}/url`)).url); } catch (e) { setError(message(e)); }
            }}><Thumb photo={p} /></button>
            {item.photos.length > 1 && <button disabled={busy} onClick={async () => {
              setBusy(true);
              setError('');
              try { await api(`/photos/${p.id}/split`, {}); await reload(); } catch (e) { setError(message(e)); }
              setBusy(false);
            }}>Split out</button>}
            <button disabled={busy} onClick={() => remove(
              { photoIds: [p.id] },
              item.photos.length === 1
                ? 'Delete this photo? It is the only one, so the item will be deleted too. This cannot be undone.'
                : 'Delete this photo? This cannot be undone.',
            )}>Delete photo</button>
          </div>
        ))}
      </div>
      {item.photos.length > 1 && <p><button disabled={busy} onClick={() => remove(
        { itemIds: [item.id] }, `Delete this item and all ${item.photos.length} photos? This cannot be undone.`,
      )}>Delete item</button></p>}
    </>
  );
}

function ClosetPage({ closet, reload }: { closet: Closet; reload: () => Promise<void> }) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [running, setRunning] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const update = (id: string, change: Partial<Upload>) =>
    setUploads((all) => all.map((u) => (u.id === id ? { ...u, ...change } : u)));
  const run = async (list: Upload[]) => {
    setRunning(true);
    uploading = true;
    await runUploads(list, update);
    uploading = false;
    setRunning(false);
    await reload();
  };
  const failed = uploads.filter((u) => u.status === 'failed');
  const done = uploads.filter((u) => u.status === 'done').length;

  return (
    <>
      <h1>{__APP_NAME__}</h1>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => {
        const list = [...(e.target.files ?? [])].map((file): Upload => ({ id: crypto.randomUUID(), file, status: 'waiting' }));
        e.target.value = '';
        if (!list.length) return;
        setUploads(list);
        void run(list);
      }} />
      <p className="row">
        <button disabled={running || failed.length > 0} onClick={() => input.current?.click()}>Add photos</button>
        <button disabled={running} onClick={() => { setPicking(!picking); setPicked([]); }}>{picking ? 'Cancel' : 'Select'}</button>
        {picking && <button disabled={picked.length < 2 || busy} onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await api('/items/group', { itemIds: picked });
            setPicked([]);
            await reload();
          } catch (e) { setError(message(e)); }
          setBusy(false);
        }}>Same item ({picked.length})</button>}
        {picking && <button disabled={!picked.length || busy} onClick={async () => {
          const photos = closet.items.filter((i) => picked.includes(i.id)).reduce((n, i) => n + i.photos.length, 0);
          if (!confirm(`Delete ${plural(picked.length, 'item')} (${plural(photos, 'photo')})? This cannot be undone.`)) return;
          setBusy(true);
          setError('');
          try {
            await deleteForever({ itemIds: picked });
            setPicked([]);
            await reload();
          } catch (e) { setError(message(e)); }
          setBusy(false);
        }}>Delete ({picked.length})</button>}
      </p>
      {error && <p role="alert">{error}</p>}
      {uploads.length > 0 && (
        <section aria-live="polite">
          <p>{done} of {uploads.length} photos uploaded{running ? '. Keep the app open.' : '.'}</p>
          <progress value={done} max={uploads.length} />
          {failed.length > 0 && !running && (
            <>
              <ul>{failed.map((u) => <li key={u.id}>{u.file.name}: {u.error}</li>)}</ul>
              <p className="row">
                <button onClick={() => run(failed)}>Retry {failed.length} failed</button>
                <button onClick={() => setUploads((all) => all.filter((u) => u.status !== 'failed'))}>Skip them</button>
              </p>
            </>
          )}
        </section>
      )}
      {closet.items.length === 0 && !running && <p>No photos yet.</p>}
      <div className="grid">
        {closet.items.map((item) => {
          const main = item.photos.find((p) => p.id === item.mainPhotoId) ?? item.photos[0];
          const on = picked.includes(item.id);
          return (
            <button key={item.id} className={on ? 'tile on' : 'tile'} aria-pressed={picking ? on : undefined}
              aria-label={`Item with ${item.photos.length} photo${item.photos.length === 1 ? '' : 's'}`}
              onClick={() => {
                if (picking) setPicked(on ? picked.filter((i) => i !== item.id) : [...picked, item.id]);
                else location.hash = `#/item/${item.id}`;
              }}>
              <Thumb photo={main} />
              {item.photos.length > 1 && <span className="count">{item.photos.length} photos</span>}
            </button>
          );
        })}
      </div>
      <footer>
        <p>{closet.items.length} items. Storage used: {mb(closet.storage.used)} of {mb(closet.storage.limit)}</p>
        <p>Version: {__VERSION__}</p>
        <button onClick={async () => { try { await signOut(); } catch (e) { setError(message(e)); } }}>Sign out</button>
      </footer>
    </>
  );
}

function App() {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  const [closet, setCloset] = useState<Closet | null>(null);
  const [error, setError] = useState('');
  const hash = useHash();
  const reload = useCallback(async () => {
    try {
      setCloset(await api<Closet>('/items'));
      setError('');
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => whenSignedOut(() => { setSignedIn(false); setCloset(null); setError(''); location.hash = ''; }), []);
  useEffect(() => { if (signedIn) void reload(); }, [signedIn, reload]);

  if (!signedIn) return <SignIn done={() => setSignedIn(true)} />;
  const id = hash.match(/^#\/item\/([\w-]+)$/)?.[1];
  return (
    <>
      {error && <p role="alert">{error} <button onClick={reload}>Try again</button></p>}
      {!closet && !error && <p>Loading…</p>}
      {/* The closet stays mounted so an upload continues while an item is open. */}
      {closet && <div hidden={!!id}><ClosetPage closet={closet} reload={reload} /></div>}
      {closet && id && <ItemPage key={id} item={closet.items.find((i) => i.id === id)} reload={reload} />}
    </>
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // Look for a new version each time the app is opened, and switch to it unless photos are uploading.
  const hadVersion = !!navigator.serviceWorker.controller;
  let updated = false;
  const refresh = () => { if (updated && !uploading) location.reload(); };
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
