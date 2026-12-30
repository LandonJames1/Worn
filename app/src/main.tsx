import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError, isSignedIn, keepForOffline, savedCloset, signIn, whenSignedOut } from './api';
import type { Closet } from './api';
import { clearJob, currentJob } from './backup';
import { ChatPage, chatOpen, useChat } from './chat';
import { ArchivePage, ClosetPage, ReviewPage } from './closet';
import type { Shared, Toast } from './closet';
import { EVERYTHING } from './filter';
import { ItemPage } from './item';
import { StylePage } from './mystyle';
import { MOST_LOOKS } from '../../shared/style';
import { OutfitEditor, OutfitPage, OutfitsPage } from './outfits';
import { SettingsPage } from './settings';
import { TripItems, TripOutfits, TripPage, TripsPage } from './trips';
import { FillPage, IdeaPage, IdeasPage } from './ideas';
import { DislikesPage } from './dislikes';
import { WishesPage } from './wishes';
import { useSuggestions } from './suggest';
import { watchKeyboard } from './keyboard';
import { runUploads } from './upload';
import type { Target, Upload } from './upload';
import { Icon, message, plural } from './ui';
import type { IconName } from './ui';
import './style.css';

declare const __APP_NAME__: string;
let uploading = false;

// Main pages reopen where you left them. Everything else opens at the top.
history.scrollRestoration = 'manual';
const scrolls = new Map<string, number>();
function useHash() {
  const [hash, setHash] = useState(location.hash);
  const shown = useRef(hash);
  useEffect(() => {
    const f = () => { scrolls.set(shown.current, scrollY); setHash(location.hash); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useLayoutEffect(() => {
    if (shown.current === hash) return;
    shown.current = hash;
    scrollTo(0, /^#\/(item|outfit|trip)\//.test(hash) ? 0 : scrolls.get(hash) ?? 0);
  }, [hash]);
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

function App() {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  const [closet, setCloset] = useState<Closet | null>(null);
  const [error, setError] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState(EVERYTHING);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Target | undefined>(undefined);
  const hash = useHash();
  const reload = useCallback(async () => {
    try {
      const fresh = await api<Closet>('/items');
      setCloset(fresh);
      setError('');
      setOffline(false);
      if (!uploading) void keepForOffline(fresh);
    } catch (e) {
      const saved = e instanceof ApiError && e.status === 0 ? await savedCloset() : null;
      if (saved) {
        setCloset((c) => c ?? saved);
        setOffline(true);
        setError('');
      } else setError(message(e));
    }
  }, []);
  const update = (f: (c: Closet) => Closet) => setCloset((c) => {
    const next = c && f(c);
    if (next) void keepForOffline(next);
    return next;
  });
  const chat = useChat(closet, update);
  const helper = useSuggestions(closet, setCloset, reload, running || offline || !!error);
  useEffect(() => whenSignedOut(() => { clearJob(); setSignedIn(false); setCloset(null); setError(''); setUploads([]); setToast(null); setView(EVERYTHING); setOffline(false); chat.clear(); location.hash = ''; }), []);
  useEffect(() => {
    if (!signedIn) return;
    // Show the closet saved on the phone right away, then bring it up to date.
    void savedCloset().then((saved) => { if (saved && isSignedIn()) setCloset((c) => c ?? saved); });
    void reload();
  }, [signedIn, reload]);
  useEffect(() => {
    if (!offline) return;
    const again = () => { if (document.visibilityState === 'visible') void reload(); };
    addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => { removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [offline, reload]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo || toast.text.length > 40 ? 3000 : 1500);
    return () => clearTimeout(t);
  }, [toast]);
  // Once every photo has arrived, the upload message clears itself. Failed photos stay until they are dealt with.
  useEffect(() => {
    if (running || !uploads.length || uploads.some((u) => u.status !== 'done' && u.status !== 'already')) return;
    const t = setTimeout(() => setUploads([]), 3000);
    return () => clearTimeout(t);
  }, [running, uploads]);
  if (!signedIn) return <SignIn done={() => setSignedIn(true)} />;

  const run = async (list: Upload[]) => {
    setRunning(uploading = true);
    const ended = new Map<string, Upload['status']>();
    await runUploads(list, (key, change) => {
      if (change.status) ended.set(key, change.status);
      setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));
    });
    uploading = false;
    await reload();
    setRunning(false);
    const to = list[0].to;
    if (to && [...ended.values()].every((s) => s === 'done')) {
      setUploads([]);
      setToast({ text: 'replaces' in to ? 'Photo replaced' : `${plural(list.length, 'photo')} added` });
    }
  };
  const failed = uploads.filter((u) => u.status === 'failed');
  const already = uploads.filter((u) => u.status === 'already').length;
  const finished = uploads.filter((u) => u.status === 'done').length + already;
  const panel = uploads.length > 0 && (
    <section className="progress" aria-live="polite">
      <p><b>{finished} of {plural(uploads.length, 'photo')} uploaded</b>
        {!running && !failed.length && <button className="square" aria-label="Dismiss" onClick={() => setUploads([])}><Icon name="x" /></button>}</p>
      {(running || failed.length > 0) && <progress value={finished} max={uploads.length} />}
      {!running && already > 0 && <p>{already === 1 ? '1 photo was' : `${already} photos were`} {uploads[0].to && 'look' in uploads[0].to ? 'already here' : 'already in your closet or archive'}.</p>}
      {failed.length > 0 && !running && (
        <>
          <ul>{failed.map((u) => <li key={u.key}>{u.file.name}: {u.error}</li>)}</ul>
          <div className="row"><button className="main" onClick={() => run(failed)}>Retry {failed.length} failed</button>
            <button onClick={() => setUploads((all) => all.filter((u) => u.status !== 'failed'))}>Skip them</button></div>
        </>
      )}
    </section>
  );
  const add = (to?: Target) => {
    if (currentJob()?.running) setToast({ text: 'Wait for the backup to finish first' });
    else if (running || failed.length) setToast({ text: running ? 'Wait for these photos to finish first' : 'Retry or skip the failed photos first' });
    else if (input.current) {
      target.current = to;
      input.current.multiple = !(to && 'replaces' in to);
      input.current.click();
    }
  };
  const [, kind, id, part] = hash.match(/^#\/(item|outfit|trip|idea)\/([\w-]+)(?:\/([\w-]+))?$/) ?? [];
  const pages = { '#/review': '#/', '#/outfits': '#/outfits', '#/trips': '#/outfits', '#/ideas': '#/outfits', '#/archive': '#/settings', '#/settings': '#/settings', '#/style': '#/settings', '#/wishes': '#/settings', '#/dislikes': '#/settings', '#/chat': '#/chat' } as Record<string, string>;
  const item = kind === 'item' ? closet?.items.find((i) => i.id === id) : undefined;
  const page = kind === 'outfit' || kind === 'trip' || kind === 'idea' ? '#/outfits' : pages[hash] ?? '#/';
  const waiting = closet?.items.filter((i) => !i.type && !i.archived).length ?? 0;
  // Tapping the page you are already on goes back to its top.
  const tab = (href: string, name: string, icon: IconName, badge = 0) => (
    <a href={href} aria-current={page === href ? 'page' : undefined} aria-label={badge ? `${name}, ${badge} new` : name}
      onClick={() => { if ((hash || '#/') === href) (document.querySelector('.talk') ?? window).scrollTo({ top: 0, behavior: 'smooth' }); }}>
      <Icon name={icon} />{badge > 0 && <i>{badge > 99 ? '99+' : badge}</i>}<span>{name}</span></a>
  );
  const shared: Shared | null = closet && { closet, update, reload, say: setToast, offline, panel, helper, adding: running, add, view, setView, chat };
  const show = (p: Shared) => {
    const gone = <div className="empty"><p>That is no longer here.</p><a className="main" href={kind === 'trip' ? '#/trips' : kind === 'idea' ? '#/ideas' : page}>Go back</a></div>;
    if (kind === 'item') return <ItemPage key={id} {...p} item={item} />;
    if (kind === 'outfit') {
      if (id === 'new') return <OutfitEditor key="new" {...p} />;
      const outfit = p.closet.outfits.find((o) => o.id === id);
      if (!outfit) return gone;
      return part === 'edit' && !offline ? <OutfitEditor key={hash} {...p} outfit={outfit} /> : <OutfitPage key={id} {...p} outfit={outfit} />;
    }
    if (kind === 'trip') {
      const trip = p.closet.trips.find((t) => t.id === id);
      if (!trip) return gone;
      if (part === 'items' && !offline) return <TripItems key={hash} {...p} trip={trip} />;
      if (part === 'outfits' && !offline) return <TripOutfits key={hash} {...p} trip={trip} />;
      return <TripPage key={id} {...p} trip={trip} />;
    }
    if (kind === 'idea') {
      const idea = p.closet.ideas.find((i) => i.id === id);
      const piece = idea?.unowned.find((u) => u.id === part);
      if (!idea) return gone;
      return piece && !offline ? <FillPage key={hash} {...p} idea={idea} piece={piece} /> : <IdeaPage key={id} {...p} idea={idea} />;
    }
    const Page = { '#/review': ReviewPage, '#/archive': ArchivePage, '#/outfits': OutfitsPage, '#/trips': TripsPage, '#/ideas': IdeasPage, '#/settings': SettingsPage, '#/style': StylePage, '#/wishes': WishesPage, '#/dislikes': DislikesPage, '#/chat': ChatPage }[hash] ?? ClosetPage;
    return <Page {...p} />;
  };
  return (
    <main>
      <input ref={input} type="file" accept="image/*" aria-label="Photos" multiple hidden onChange={(e) => {
        let files = [...(e.target.files ?? [])];
        const room = target.current && 'look' in target.current ? MOST_LOOKS - (closet?.looks.length ?? 0) : Infinity;
        if (files.length > room) {
          setToast({ text: `Only ${plural(room, 'more photo')} can be added, so ${files.length - room} ${files.length - room === 1 ? 'was' : 'were'} left out` });
          files = files.slice(0, room);
        }
        const list = files.map((file): Upload => ({ key: crypto.randomUUID(), file, to: target.current, status: 'waiting' }));
        e.target.value = '';
        if (!list.length) return;
        setUploads(list);
        if (!target.current) {
          location.hash = '#/review';
          scrollTo(0, 0);
          scrolls.delete('#/review');
        }
        void run(list);
      }} />
      {error && <p className="pad" role="alert">{error} <button className="word" onClick={reload}>Try again</button></p>}
      {!closet && !error && <p className="empty">Opening your closet…</p>}
      {offline && <p className="offline" role="status">Offline, view only</p>}
      {shared && show(shared)}
      <nav aria-label="Main">
        {tab('#/', 'Closet', 'closet', waiting)}
        {tab('#/outfits', 'Outfits', 'outfits')}
        <button aria-label="Add photos" disabled={offline || !closet} onClick={() => add()}><Icon name="plus" /><span>Add</span></button>
        {tab('#/chat', 'Chat', 'chat')}
        {tab('#/settings', 'Settings', 'settings')}
      </nav>
      {toast && (
        <div className="toast" role="status"><span>{toast.text}</span>
          {toast.undo && <button onClick={async () => {
            const { undo } = toast;
            setToast(null);
            try { await undo!(); await reload(); setToast({ text: 'Undone' }); } catch (e) { setToast({ text: message(e) }); }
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
  const refresh = () => { if (updated && !uploading && !currentJob() && !chatOpen() && !document.querySelector('dialog[open], .actions')) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { updated = hadVersion; refresh(); });
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}
watchKeyboard();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
