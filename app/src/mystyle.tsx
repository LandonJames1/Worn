import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TEXT_LIMIT } from '../../shared/lists';
import { ABOUT_NAMES, MEASURES, MOST_GROUPS, MOST_GROUP_NAME, MOST_LOOKS, MOST_NOTE, MOST_PREFERENCES, STYLE, sameGroup } from '../../shared/style';
import type { Measure, Style } from '../../shared/style';
import { api, deleteForever } from './api';
import type { Look } from './api';
import type { Shared } from './closet';
import { flip } from './filter';
import { GUIDES, MeasureSheet } from './measure';
import { Full, Icon, Sheet, Thumb, message, plural } from './ui';

// Sizes that are numbers open the number keyboard. They are saved as words, such as "5 ft 10 in" and "32 waist, 30 inseam".
// half: allows a decimal, such as shoe size 10.5.
type Unit = { unit: string; name: string; most: number; half?: boolean };
const HEIGHT: Unit[] = [{ unit: 'ft', name: 'Feet', most: 8 }, { unit: 'in', name: 'Inches', most: 11.9, half: true }];
const WEIGHT: Unit[] = [{ unit: 'lb', name: 'Weight', most: 999 }];
const PANTS: Unit[] = [{ unit: 'waist', name: 'Waist', most: 99 }, { unit: 'inseam', name: 'Inseam', most: 99 }];
const SHOES: Unit[] = [{ unit: '', name: 'Shoe size', most: 60, half: true }];
const TOP_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'];
function Numbers({ name, units, between = '', value, change, disabled }: { name: string; units: Unit[]; between?: string; value: string; change: (v: string) => void; disabled: boolean }) {
  // A single number is also read without its unit, as it was typed before there was one.
  const parts = units.map((u) => value.match(new RegExp(units.length > 1 ? `([\\d.]+) ${u.unit}` : '[\\d.]+'))?.at(-1) ?? '');
  return (
    <div className={`numbers${units.length > 1 ? '' : ' one'}`} role="group" aria-label={name}>
      <span>{name}</span>
      <div>{units.map((u, i) => (
        <label key={u.unit}><input value={parts[i]} inputMode={u.half ? 'decimal' : 'numeric'} aria-label={u.name} disabled={disabled} autoComplete="off"
          onChange={(e) => {
            const typed = e.target.value.replace(',', '.').replace(u.half ? /[^\d.]/g : /\D/g, '');
            // Anything that cannot be a real size is not taken.
            if (typed && (Number(typed) > u.most || !/^\d+(\.\d?)?$/.test(typed))) return;
            change(units.map((x, n) => { const v = n === i ? typed : parts[n]; return v && `${v} ${x.unit}`.trim(); }).filter(Boolean).join(between));
          }} />{u.unit && <span>{u.unit}</span>}</label>
      ))}</div>
    </div>
  );
}

const tidy = (name: string) => name.replace(/\s+/g, ' ').trim();
const GroupName = ({ label, name, set, disabled }: { label: string; name: string; set: (v: string) => void; disabled?: boolean }) => (
  <label>{label}<input value={name} maxLength={MOST_GROUP_NAME} disabled={disabled} autoComplete="off" autoCapitalize="sentences" onChange={(e) => set(e.target.value)} /></label>
);

// Names a group: for photos that were picked, where an existing group can be tapped instead, or to rename one.
function GroupSheet({ heading, groups, start = '', done, save, close }: { heading: string; groups: string[]; start?: string; done: string; save: (name: string) => Promise<void>; close: () => void }) {
  const [name, setName] = useState(start);
  const [busy, setBusy] = useState(false);
  const go = async (to: string) => { setBusy(true); await save(to); setBusy(false); };
  return (
    <Sheet heading={heading} close={close} foot={<button className="main" disabled={busy || !tidy(name) || tidy(name) === start} onClick={() => void go(tidy(name))}>{busy ? 'Saving…' : done}</button>}>
      {groups.length > 0 && <div className="choices">{groups.map((g) => <button key={g} className="choice" disabled={busy} onClick={() => void go(g)}>{g}</button>)}</div>}
      <GroupName label={groups.length ? 'New group' : 'Name'} name={name} set={setName} disabled={busy} />
    </Sheet>
  );
}

function LookSheet({ look, groups, close, reload, say, offline }: Pick<Shared, 'reload' | 'say' | 'offline'> & { look: Look; groups: string[]; close: () => void }) {
  const [mine, setMine] = useState(look.groups);
  const [name, setName] = useState('');
  const next = [...mine, ...(tidy(name) && !mine.some((g) => sameGroup(g, tidy(name))) ? [tidy(name)] : [])];
  const same = next.length === look.groups.length && next.every((g) => look.groups.includes(g));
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
        <button className="main" disabled={busy || next.length > MOST_GROUPS || (same && note.trim() === (look.note ?? ''))} onClick={() => void act(() => api('/looks/note', { id: look.id, note, groups: next }), 'Saved')}>Save</button>
      </div>
    )}>
      <span className="stage"><Full photo={look} /></span>
      <label>What I like<textarea rows={3} value={note} maxLength={MOST_NOTE} disabled={offline} onChange={(e) => setNote(e.target.value)} /></label>
      <h3>Groups</h3>
      {groups.length > 0 && <div className="choices">{groups.map((g) => <button key={g} className="choice" aria-pressed={mine.includes(g)} disabled={offline} onClick={() => setMine(flip(mine, g))}>{g}</button>)}</div>}
      {!offline && <GroupName label="New group" name={name} set={setName} />}
    </Sheet>
  );
}

const INCHES = Object.fromEntries(MEASURES.map((m) => [m, [{ unit: 'in', name: `${GUIDES[m].name} in inches`, most: 99.9, half: true }]])) as Record<Measure, Unit[]>;
const NONE = '';
export function StylePage({ closet, update, reload, say, offline, panel, adding, add }: Shared) {
  const saved = closet.style;
  const [draft, setDraft] = useState<Partial<Style>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [guide, setGuide] = useState<Measure | null>(null);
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
  // A closet saved on the phone before there were groups does not have them.
  const looks = closet.looks.map((l) => ({ ...l, groups: l.groups ?? [] }));
  const look = looks.find((l) => l.id === open);
  const groups = [...new Set(looks.flatMap((l) => l.groups))].sort((a, b) => a.localeCompare(b));
  // Which group is shown. NONE is the photos that are in no group.
  const [chosen, setShown] = useState<string | null>(null);
  const shown = chosen !== null && (chosen === NONE ? looks.some((l) => !l.groups.length) : groups.includes(chosen)) ? chosen : null;
  const list = looks.filter((l) => shown === null || (shown === NONE ? !l.groups.length : l.groups.includes(shown)));
  const [picked, setPicked] = useState<string[] | null>(null);
  const [naming, setNaming] = useState<'add' | 'rename' | null>(null);
  const picks = picked?.filter((id) => list.some((l) => l.id === id)) ?? [];
  const regroup = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await reload();
      setPicked(null);
      setNaming(null);
      say({ text: done });
    } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  useEffect(() => { if (open && !look) setOpen(null); }, [open, look]);
  return (
    <>
      <h1 className="mid"><span>My style</span></h1>
      <div className="pad item about">
        <div className="fields">
          <Numbers name={ABOUT_NAMES.height} units={HEIGHT} between=" " value={value('height')} change={(v) => type('height', v)} disabled={offline} />
          <Numbers name={ABOUT_NAMES.weight} units={WEIGHT} value={value('weight')} change={(v) => type('weight', v)} disabled={offline} />
          <Numbers name={ABOUT_NAMES.bottoms} units={PANTS} between=", " value={value('bottoms')} change={(v) => type('bottoms', v)} disabled={offline} />
          <label>{ABOUT_NAMES.tops}
            <select value={value('tops')} disabled={offline} onChange={(e) => type('tops', e.target.value)}>
              <option value="" />
              {[...TOP_SIZES, ...(value('tops') && !TOP_SIZES.includes(value('tops')) ? [value('tops')] : [])].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <Numbers name={ABOUT_NAMES.shoes} units={SHOES} value={value('shoes')} change={(v) => type('shoes', v)} disabled={offline} />
          <label className="build">{ABOUT_NAMES.build}<input value={value('build')} maxLength={TEXT_LIMIT} disabled={offline} autoComplete="off" autoCapitalize="sentences" onChange={(e) => type('build', e.target.value)} /></label>
        </div>
        <h2>Measurements</h2>
        <div className="fields measures">
          {MEASURES.map((m) => (
            <div key={m}>
              <Numbers name={GUIDES[m].name} units={INCHES[m]} value={value(m)} change={(v) => type(m, v)} disabled={offline} />
              <button className="how" aria-label={`How to measure your ${GUIDES[m].name.toLowerCase()}`} onClick={() => setGuide(m)}>How to measure</button>
            </div>
          ))}
        </div>
        <label>Preferences<textarea ref={box} rows={5} value={preferences} maxLength={MOST_PREFERENCES} disabled={offline} onChange={(e) => type('preferences', e.target.value)} /></label>
      </div>
      <h2 className="section"><span>Outfits I like</span><small>{looks.length} of {MOST_LOOKS}</small></h2>
      {panel}
      {groups.length > 0 && (
        <div className="chips" role="group" aria-label="Groups">
          {[null, ...groups, ...(looks.some((l) => !l.groups.length) ? [NONE] : [])].map((g) => (
            <button key={g ?? 'all'} aria-pressed={shown === g} onClick={() => setShown(g)}>{g === null ? 'All' : g || 'No group'}
              <small>{g === null ? looks.length : looks.filter((l) => (g ? l.groups.includes(g) : !l.groups.length)).length}</small></button>
          ))}
        </div>
      )}
      {looks.length > 0 && (
        <div className="grid cols3">
          {list.map((l) => (
            <button key={l.id} className="tile" aria-label={l.note ?? `Outfit photo ${looks.indexOf(l) + 1}`} aria-pressed={picked ? picks.includes(l.id) : undefined}
              onClick={() => (picked ? setPicked(flip(picked, l.id)) : setOpen(l.id))}>
              <span className="stage"><Thumb photo={l} />{picked && <span className="tick"><Icon name="check" /></span>}</span>
              <span className="caption"><span>{l.note}</span></span>
            </button>
          ))}
        </div>
      )}
      {!offline && !picked && (
        <div className="row pad">
          {looks.length < MOST_LOOKS && <button disabled={adding} onClick={() => add({ look: { groups: shown ? [shown] : [] } })}>Add outfit photos</button>}
          {looks.length > 0 && !changed.length && <button onClick={() => setPicked([])}>Group photos</button>}
          {shown && <button onClick={() => setNaming('rename')}>Rename group</button>}
          {shown && <button className="danger" disabled={busy} onClick={() => {
            if (confirm(`Delete the group ${shown}? Its photos stay.`)) void regroup(() => api('/looks/group', { ids: list.map((l) => l.id), name: shown, remove: true }), 'Group deleted');
          }}>Delete group</button>}
        </div>
      )}
      {picked && (
        <div className="actions" role="toolbar" aria-label="Group photos">
          <button disabled={busy} onClick={() => setPicked(null)}>Cancel</button>
          {shown && <button disabled={busy || !picks.length} onClick={() => void regroup(() => api('/looks/group', { ids: picks, name: shown, remove: true }), `Removed from ${shown}`)}>Remove</button>}
          <button className="main" disabled={busy || !picks.length} onClick={() => setNaming('add')}>Add to group ({picks.length})</button>
        </div>
      )}
      {naming === 'add' && picks.length > 0 && <GroupSheet heading="Add to group" groups={groups.filter((g) => g !== shown)} done="Add" close={() => setNaming(null)}
        save={(name) => regroup(() => api('/looks/group', { ids: picks, name }), `${plural(picks.length, 'photo')} added to ${name}`)} />}
      {naming === 'rename' && shown && <GroupSheet heading="Rename group" groups={[]} start={shown} done="Save" close={() => setNaming(null)}
        save={(name) => regroup(async () => { await api('/looks/group/rename', { from: shown, to: name }); setShown(groups.find((g) => g !== shown && sameGroup(g, name)) ?? name); }, 'Group renamed')} />}
      {guide && <MeasureSheet measure={guide} close={() => setGuide(null)} />}
      {look && <LookSheet key={look.id} look={look} groups={groups} close={() => setOpen(null)} reload={reload} say={say} offline={offline} />}
      {changed.length > 0 && !offline && !picked && (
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
