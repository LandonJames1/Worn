import { useRef, useState } from 'react';
import { signOut } from './api';
import { clearJob, makeBackup, openBackup, restoreBackup, useJob } from './backup';
import type { Shared } from './closet';
import { COLUMNS, saveColumns, savedColumns } from './pinch';
import { Icon, message, plural } from './ui';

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

export function SettingsPage({ closet, say, offline, adding, reload }: Shared) {
  const job = useJob();
  const input = useRef<HTMLInputElement>(null);
  const [last, setLast] = useState(() => localStorage.getItem(LAST_KEY));
  const [cols, setCols] = useState(savedColumns);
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
      <div className="pad item">
        <a className="line" href="#/archive"><span>Archive</span><span>{archived}<Icon name="right" /></span></a>
        <h2>Backup</h2>
        <p>A backup is one file with every item, detail, photo, outfit, and trip, including your archive. Keep it somewhere other than this phone, such as iCloud Drive.</p>
        <p className="hint">{last ? `Last saved ${new Date(last).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No backup has been saved from this device yet.'}</p>
        {job && (
          <section className="progress job" aria-live="polite">
            {job.running && <><p><b>{job.kind === 'backup' ? 'Getting photos' : 'Restoring items'}: {job.done} of {job.total}</b><span>Keep the app open</span></p><progress value={job.done} max={job.total || 1} /></>}
            {job.error && <p role="alert">{job.error}</p>}
            {job.file && <p><b>Backup ready: {plural(job.items!, 'item')}, {plural(job.photos!, 'photo')}, {mb(job.file.size)}</b></p>}
            {job.result && (
              <>
                <p><b>Restored {plural(job.result.restored, 'item')}.</b>{job.result.outfits + job.result.trips > 0 && <span>{plural(job.result.outfits, 'outfit')} and {plural(job.result.trips, 'trip')} too</span>}{job.result.here > 0 && <span>{plural(job.result.here, 'item')} already here</span>}</p>
                {job.result.failed.length > 0 && <p role="alert">{plural(job.result.failed.length, 'item')} could not be restored: {job.result.failed[0]}. Choose the same file again to retry.</p>}
              </>
            )}
          </section>
        )}
        <div className="row spaced">
          {job?.file
            ? <button className="main wide" onClick={async () => {
                if (!(await save(job.file!))) return;
                const now = new Date().toISOString();
                localStorage.setItem(LAST_KEY, now);
                setLast(now);
                clearJob();
              }}>Save backup file</button>
            : <button className="main wide" disabled={busy} onClick={() => void makeBackup()}>Make a backup</button>}
          <button className="wide" disabled={busy} onClick={() => input.current?.click()}>Restore from a backup</button>
        </div>
        <input ref={input} type="file" accept=".zip,application/zip" aria-label="Backup file" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void choose(file);
        }} />
        <h2>Items per row</h2>
        <p>Pinch with two fingers in your closet, or choose here.</p>
        <div className="segments" role="group" aria-label="Items per row">
          {COLUMNS.map((n) => <button key={n} aria-pressed={cols === n} onClick={() => { setCols(n); saveColumns(n); }}>{n}</button>)}
        </div>
        <h2>Photo storage</h2>
        <p>{mb(closet.storage.used)} of {mb(closet.storage.limit)} used</p>
        {closet.ai && (
          <>
            <h2>Claude</h2>
            <p>{closet.ai.ready
              ? `Suggests a type, color, and pattern for new photos. ${dollars(closet.ai.spent)} of the $${closet.ai.limit} monthly limit used.`
              : 'Not set up yet.'}</p>
          </>
        )}
        <h2>App</h2>
        <p>Version: {__VERSION__}</p>
        <div className="row spaced"><button disabled={!!job?.running} onClick={async () => { try { await signOut(); } catch (e) { say({ text: message(e) }); } }}>Sign out</button></div>
      </div>
    </>
  );
}
