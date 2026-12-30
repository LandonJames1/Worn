import { useRef, useState } from 'react';
import type { Place } from '../../shared/weather';
import { api, savePlace, savedPlace, signOut } from './api';
import { clearJob, makeBackup, openBackup, restoreBackup, useJob } from './backup';
import type { Shared } from './closet';
import { Icon, Sheet, message, plural } from './ui';
import type { IconName } from './ui';

declare const __VERSION__: string;
const mb = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const dollars = (n: number) => (n > 0 && n < 0.01 ? 'Less than $0.01' : `$${n.toFixed(2)}`);
const LAST_KEY = `worn-last-backup:${import.meta.env.BASE_URL}`;

// On a phone this opens the share sheet, where "Save to Files" is. On a computer it downloads.
async function save(file: File) {
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}

// Every row looks the same: what it is, what it is set to, and an arrow if it opens something.
type RowProps = { icon: IconName; name: string; value?: string; note?: string; href?: string; run?: () => void; disabled?: boolean };
function Row({ icon, name, value, note, href, run, disabled }: RowProps) {
  const inside = <><Icon name={icon} /><span className="name">{name}{note && <small>{note}</small>}</span>{value !== undefined && <span className="value">{value}</span>}<Icon name="right" /></>;
  return href ? <a className="set" href={href}>{inside}</a> : <button className="set" disabled={disabled} onClick={run}>{inside}</button>;
}
const Meter = ({ icon, name, value, part }: { icon: IconName; name: string; value: string; part: number }) => (
  <div className="set meter"><Icon name={icon} /><span className="name">{name}</span><span className="value">{value}</span><progress value={Math.min(1, part)} max={1} aria-label={name} /></div>
);

function CitySheet({ place, pick, close, offline }: { place: Place | null; pick: (p: Place | null) => void; close: () => void; offline: boolean }) {
  const [found, setFound] = useState<Place[] | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Sheet heading="City" close={close}>
      {place && <div className="offer now"><p><b>{place.name}</b></p><button onClick={() => pick(null)}>Remove</button></div>}
      <form className="city" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        setFound(null);
        try { setFound((await api<{ places: Place[] }>('/places', { name: typed.trim() })).places); } catch (err) { setError(message(err)); }
        setBusy(false);
      }}>
        <input value={typed} aria-label="City" placeholder="City" maxLength={80} autoComplete="off" autoCorrect="off" autoCapitalize="words" enterKeyHint="search" disabled={offline} onChange={(e) => setTyped(e.target.value)} />
        <button className="main" disabled={busy || offline || typed.trim().length < 2}>{busy ? 'Finding…' : 'Find'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {found && !found.length && <p role="status">No city found</p>}
      {!!found?.length && <div className="options" role="group" aria-label="Cities">{found.map((p) => <button key={p.name} onClick={() => pick(p)}>{p.name}</button>)}</div>}
      <a className="credit" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>
    </Sheet>
  );
}

export function SettingsPage({ closet, say, offline, adding, reload }: Shared) {
  const job = useJob();
  const input = useRef<HTMLInputElement>(null);
  const [last, setLast] = useState(() => localStorage.getItem(LAST_KEY));
  const [place, setPlace] = useState(savedPlace);
  const [finding, setFinding] = useState(false);
  const archived = closet.items.filter((i) => i.archived).length;
  const busy = offline || adding || !!job?.running;

  const choose = async (file: File) => {
    try {
      const backup = await openBackup(file);
      const { items, savedAt } = backup.closet;
      const day = new Date(savedAt).toLocaleDateString('en-US', { dateStyle: 'medium' });
      const photos = items.reduce((n, i) => n + i.photos.length, 0);
      if (confirm(`This backup is from ${day} and has ${plural(items.length, 'item')} and ${plural(photos, 'photo')}. Add what is missing? Items already in your closet will not change.`)) {
        void restoreBackup(backup, reload);
      }
    } catch (e) { say({ text: message(e) }); }
  };

  return (
    <>
      <h1><span>Settings</span></h1>
      <div className="pad item settings">
        <div className="sets">
          <Row icon="user" name="My style" href="#/style" />
          <Row icon="bag" name="Wish list" value={String(closet.wishes.length)} href="#/wishes" />
          <Row icon="down" name="Disliked outfits" value={String(closet.dislikes.length)} href="#/dislikes" />
          <Row icon="pin" name="City" value={place?.name.split(',')[0] ?? 'Not set'} run={() => setFinding(true)} />
          <Row icon="archive" name="Archive" value={String(archived)} href="#/archive" />
        </div>
        <h2>Backup</h2>
        {job && (
          <section className="progress job" aria-live="polite">
            {job.running && <><p><b>{job.kind === 'backup' ? 'Getting photos' : 'Restoring items'}: {job.done} of {job.total}</b></p><progress value={job.done} max={job.total || 1} /></>}
            {job.error && <p role="alert">{job.error}</p>}
            {job.file && <p><b>Backup ready: {plural(job.items!, 'item')}, {plural(job.photos!, 'photo')}, {mb(job.file.size)}</b></p>}
            {job.result && (
              <>
                <p><b>Restored {plural(job.result.restored, 'item')}.</b>{job.result.outfits + job.result.trips > 0 && <span>{plural(job.result.outfits, 'outfit')} and {plural(job.result.trips, 'trip')} too</span>}{job.result.looks > 0 && <span>{plural(job.result.looks, 'photo')} in My style</span>}{job.result.here > 0 && <span>{plural(job.result.here, 'item')} already here</span>}</p>
                {job.result.missed && <p role="alert">My style and photos of you could not be fully restored: {job.result.missed}.</p>}
                {job.result.failed.length > 0 && <p role="alert">{plural(job.result.failed.length, 'item')} could not be restored: {job.result.failed[0]}. Choose the same file again to retry.</p>}
              </>
            )}
          </section>
        )}
        {job?.file && <button className="main ready" onClick={async () => {
          if (!(await save(job.file!))) return;
          const now = new Date().toISOString();
          localStorage.setItem(LAST_KEY, now);
          setLast(now);
          clearJob();
        }}>Save backup file</button>}
        <div className="sets">
          <Row icon="save" name="Make a backup" disabled={busy} run={() => void makeBackup()}
            note={last ? `Last saved ${new Date(last).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Never saved'} />
          <Row icon="restore" name="Restore from a backup" disabled={busy} run={() => input.current?.click()} />
        </div>
        <input ref={input} type="file" accept=".zip,application/zip" aria-label="Backup file" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void choose(file);
        }} />
        <h2>Usage</h2>
        <div className="sets">
          {closet.ai && <Meter icon="chat" name="Claude this month" part={closet.ai.spent / closet.ai.limit} value={closet.ai.ready ? `${dollars(closet.ai.spent)} of $${closet.ai.limit}` : 'Not set up'} />}
          <Meter icon="photos" name="Photos" part={closet.storage.used / closet.storage.limit} value={`${mb(closet.storage.used)} of ${mb(closet.storage.limit).replace('.00', '')}`} />
        </div>
        <button className="out" disabled={!!job?.running} onClick={async () => { try { await signOut(); } catch (e) { say({ text: message(e) }); } }}>Sign out</button>
        <p className="version">Version {__VERSION__}</p>
      </div>
      {finding && <CitySheet place={place} offline={offline} close={() => setFinding(false)} pick={(p) => { savePlace(p); setPlace(p); setFinding(false); }} />}
    </>
  );
}
