import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TEXT_LIMIT } from '../../shared/lists';
import { ABOUT, ABOUT_NAMES, MOST_LOOKS, MOST_NOTE, MOST_PREFERENCES, STYLE } from '../../shared/style';
import type { Style } from '../../shared/style';
import { api, deleteForever } from './api';
import type { Look } from './api';
import type { Shared } from './closet';
import { Full, Sheet, Thumb, message } from './ui';

function LookSheet({ look, close, reload, say, offline }: Pick<Shared, 'reload' | 'say' | 'offline'> & { look: Look; close: () => void }) {
  const [note, setNote] = useState(look.note ?? '');
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await reload();
      close();
      say({ text: done });
    } catch (e) { say({ text: message(e) }); setBusy(false); }
  };
  return (
    <Sheet heading="Outfit I like" close={close} foot={!offline && (
      <div className="pair">
        <button className="danger" disabled={busy} onClick={() => { if (confirm('Delete this photo?')) void act(() => deleteForever({ photoIds: [look.id] }), 'Photo deleted'); }}>Delete</button>
        <button className="main" disabled={busy || note.trim() === (look.note ?? '')} onClick={() => void act(() => api('/looks/note', { id: look.id, note }), 'Note saved')}>Save</button>
      </div>
    )}>
      <span className="stage"><Full photo={look} /></span>
      <label>What I like<textarea rows={3} value={note} maxLength={MOST_NOTE} disabled={offline} onChange={(e) => setNote(e.target.value)} /></label>
    </Sheet>
  );
}

export function StylePage({ closet, update, reload, say, offline, panel, adding, add }: Shared) {
  const saved = closet.style;
  const [draft, setDraft] = useState<Partial<Style>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const value = (f: keyof Style) => draft[f] ?? saved[f] ?? '';
  const changed = STYLE.filter((f) => f in draft && value(f).trim() !== (saved[f] ?? ''));
  const type = (f: keyof Style, v: string) => setDraft((d) => ({ ...d, [f]: v }));
  const preferences = value('preferences');
  useLayoutEffect(() => {
    // Measuring makes the page shorter for a moment, which must not move it.
    const at = scrollY;
    box.current!.style.height = 'auto';
    box.current!.style.height = `${box.current!.scrollHeight}px`;
    if (scrollY !== at) scrollTo(0, at);
  }, [preferences]);
  const looks = closet.looks;
  const look = looks.find((l) => l.id === open);
  useEffect(() => { if (open && !look) setOpen(null); }, [open, look]);
  return (
    <>
      <h1 className="mid"><span>My style</span></h1>
      <div className="pad item about">
        <div className="fields">
          {ABOUT.map((f) => <label key={f}>{ABOUT_NAMES[f]}<input value={value(f)} maxLength={TEXT_LIMIT} disabled={offline} autoComplete="off" onChange={(e) => type(f, e.target.value)} /></label>)}
        </div>
        <label>Preferences<textarea ref={box} rows={5} value={preferences} maxLength={MOST_PREFERENCES} disabled={offline} onChange={(e) => type('preferences', e.target.value)} /></label>
      </div>
      <h2 className="section"><span>Outfits I like</span><small>{looks.length} of {MOST_LOOKS}</small></h2>
      {panel}
      {looks.length > 0 && (
        <div className="grid cols3">
          {looks.map((l, i) => (
            <button key={l.id} className="tile" aria-label={l.note ?? `Outfit photo ${i + 1}`} onClick={() => setOpen(l.id)}>
              <span className="stage"><Thumb photo={l} /></span>
              <span className="caption"><span>{l.note}</span></span>
            </button>
          ))}
        </div>
      )}
      {!offline && looks.length < MOST_LOOKS && <div className="row pad"><button disabled={adding} onClick={() => add({ look: true })}>Add outfit photos</button></div>}
      {look && <LookSheet key={look.id} look={look} close={() => setOpen(null)} reload={reload} say={say} offline={offline} />}
      {changed.length > 0 && !offline && (
        <div className="actions" role="toolbar" aria-label="Save or cancel">
          <button disabled={busy} onClick={() => setDraft({})}>Cancel</button>
          <button className="main" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const { style } = await api<{ style: Style }>('/style', Object.fromEntries(changed.map((f) => [f, value(f)])));
              update((c) => ({ ...c, style }));
              setDraft({});
              say({ text: 'Saved' });
            } catch (e) { say({ text: message(e) }); }
            setBusy(false);
          }}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </>
  );
}
