import { useState } from 'react';
import { COLORS, FIELDS, GROUPS, PATTERNS, MOST_COLORS, TEXT_LIMIT, choicesFor, joinColors, splitColors, suits } from '../../shared/lists';
import type { ByType, Details, Field } from '../../shared/lists';
import { api } from './api';
import type { Item } from './api';
import { inWords, suggestedFor } from './suggest';
import { Sheet, Swatch, message, plural } from './ui';

export const LABEL: Record<Field, string> = { name: 'Name', type: 'Type', fit: 'Fit', sleeves: 'Sleeves', color: 'Color', pattern: 'Pattern', brand: 'Brand', size: 'Size', fits: 'Fits me', spots: 'Where', material: 'Material' };

// Edits one item or many. Only the fields you touch are changed.
export function DetailsSheet({ items, close, saved }: { items: Item[]; close: () => void; saved: (count: number) => Promise<void> }) {
  const [set, setSet] = useState<Partial<Details>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mixed = (f: Field) => !(f in set) && new Set(items.map((i) => i[f])).size > 1;
  const value = (f: Field) => (f in set ? set[f] ?? null : mixed(f) ? null : items[0][f]);
  const typeIn = (s: Partial<Details>, i: Item) => ('type' in s ? s.type : i.type);
  // A fit chosen for a shirt is dropped if the type is then changed to jeans.
  const tidy = (s: Partial<Details>) => Object.fromEntries(Object.entries(s).filter(([f, v]) => !v || items.every((i) => suits(f as Field, v, typeIn(s, i)))));
  const change = (f: Field, v: string | null) => setSet((s) => tidy({ ...s, [f]: v, ...(f === 'fits' ? { spots: null } : {}) }));
  // Only what makes sense for every item being edited.
  const shared = (f: ByType) => choicesFor(f, typeIn(set, items[0])).filter((v) => items.every((i) => choicesFor(f, typeIn(set, i)).includes(v)));
  const changed = FIELDS.filter((f) => f in set);
  // Offered only when Claude suggests the same for every item being edited.
  const offers = items.map(suggestedFor);
  // Names are given one item at a time.
  if (items.length > 1) offers.forEach((o) => { delete o.name; });
  const offer = offers.every((o) => JSON.stringify(o) === JSON.stringify(offers[0])) && Object.keys(offers[0]).some((f) => !(f in set)) ? offers[0] : {};
  const leave = () => {
    if (!changed.length || confirm('Close without saving these details?')) close();
  };
  const choices = (f: Field, list: readonly string[], swatch = false) => (
    <div className="choices" role="group" aria-label={LABEL[f]}>
      {list.map((v) => {
        // Several colors, or places, can be on at once, in the order they were tapped.
        const colors = f === 'color' || f === 'spots' ? splitColors(value(f)) : null;
        const on = colors ? colors.includes(v) : value(f) === v;
        return (
          <button key={v} className="choice" aria-pressed={on} disabled={!!colors && !on && colors.length >= MOST_COLORS}
            onClick={() => change(f, colors ? joinColors(on ? colors.filter((c) => c !== v) : [...colors, v]) : on ? null : v)}>
            {swatch && <Swatch color={v} />}{v}
          </button>
        );
      })}
    </div>
  );
  const heading = (f: Field, note = '') => <h3>{LABEL[f]}{note && <small>{note}</small>}{mixed(f) && <small>These items differ</small>}</h3>;

  const text = (f: Field) => (
    <label key={f}>{LABEL[f]}
      <input value={value(f) ?? ''} maxLength={TEXT_LIMIT} autoComplete="off" autoCapitalize={f === 'size' ? 'characters' : f === 'name' ? 'sentences' : 'words'}
        placeholder={mixed(f) ? 'These items differ' : undefined} onChange={(e) => change(f, e.target.value)} />
    </label>
  );

  return (
    <Sheet heading={items.length === 1 ? 'Details' : `Details for ${plural(items.length, 'item')}`} close={leave} foot={
      <button className="main" disabled={!changed.length || busy} onClick={async () => {
        setBusy(true);
        setError('');
        try {
          await api('/items/details', { itemIds: items.map((i) => i.id), set });
          await saved(items.length);
        } catch (e) {
          setError(message(e));
          setBusy(false);
        }
      }}>{busy ? 'Saving…' : items.length === 1 ? 'Save' : `Save to ${plural(items.length, 'item')}`}</button>
    }>
      {error && <p role="alert">{error}</p>}
      {Object.keys(offer).length > 0 && (
        <div className="offer"><p><span>Claude suggests</span>{offer.name && <b>{offer.name}</b>}<b>{inWords(offer)}</b></p>
          <button onClick={() => setSet((s) => tidy({ ...offer, ...s }))}>Use</button></div>
      )}
      {items.length === 1 && text('name')}
      {heading('type')}
      {Object.entries(GROUPS).map(([group, types]) => <div key={group}>{choices('type', types)}</div>)}
      {(['fit', 'sleeves'] as const).map((f) => shared(f).length > 0 && <div key={f}>{heading(f)}{choices(f, shared(f))}</div>)}
      {heading('color')}{choices('color', Object.keys(COLORS), true)}
      {heading('pattern')}{choices('pattern', PATTERNS)}
      {(['brand', 'size'] as const).map((f) => text(f))}
      {shared('fits').length > 0 && <>{heading('fits')}{choices('fits', shared('fits'))}</>}
      {!!value('fits') && value('fits') !== 'Just right' && shared('spots').length > 0 && <>{heading('spots')}{choices('spots', shared('spots'))}</>}
      {text('material')}
    </Sheet>
  );
}
