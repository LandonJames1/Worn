import { useState } from 'react';
import { COLORS, FIELDS, GROUPS, PATTERNS, TEXT_LIMIT } from '../../shared/lists';
import type { Details, Field } from '../../shared/lists';
import { api } from './api';
import type { Item } from './api';
import { inWords, suggestedFor } from './suggest';
import { Sheet, Swatch, message, plural } from './ui';

export const LABEL: Record<Field, string> = { name: 'Name', type: 'Type', color: 'Color', pattern: 'Pattern', brand: 'Brand', size: 'Size', material: 'Material' };

// Edits one item or many. Only the fields you touch are changed.
export function DetailsSheet({ items, close, saved }: { items: Item[]; close: () => void; saved: (count: number) => Promise<void> }) {
  const [set, setSet] = useState<Partial<Details>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mixed = (f: Field) => !(f in set) && new Set(items.map((i) => i[f])).size > 1;
  const value = (f: Field) => (f in set ? set[f] ?? null : mixed(f) ? null : items[0][f]);
  const change = (f: Field, v: string | null) => setSet((s) => ({ ...s, [f]: v }));
  const changed = FIELDS.filter((f) => f in set);
  // Offered only when Claude suggests the same for every item being edited.
  const offers = items.map(suggestedFor);
  const offer = offers.every((o) => JSON.stringify(o) === JSON.stringify(offers[0])) && Object.keys(offers[0]).some((f) => !(f in set)) ? offers[0] : {};
  const leave = () => {
    if (!changed.length || confirm('Close without saving these details?')) close();
  };
  const choices = (f: Field, list: readonly string[], swatch = false) => (
    <div className="choices" role="group" aria-label={LABEL[f]}>
      {list.map((v) => {
        const on = value(f) === v;
        return (
          <button key={v} className="choice" aria-pressed={on} onClick={() => change(f, on ? null : v)}>
            {swatch && <Swatch color={v} />}{v}
          </button>
        );
      })}
    </div>
  );
  const heading = (f: Field, note = '') => <h3>{LABEL[f]}{note && <small>{note}</small>}{mixed(f) && <small>These items differ</small>}</h3>;

  const text = (f: Field, hint: string) => (
    <label key={f}>{LABEL[f]}
      <input value={value(f) ?? ''} maxLength={TEXT_LIMIT} autoComplete="off" autoCapitalize={f === 'size' ? 'characters' : f === 'name' ? 'sentences' : 'words'}
        placeholder={mixed(f) ? 'These items differ' : hint} onChange={(e) => change(f, e.target.value)} />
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
        <div className="offer"><p><span>Claude suggests</span><b>{inWords(offer)}</b></p>
          <button onClick={() => setSet((s) => ({ ...offer, ...s }))}>Use</button></div>
      )}
      {items.length === 1 && text('name', "Optional, like Dad's old jacket")}
      {heading('type')}
      {Object.entries(GROUPS).map(([group, types]) => <div key={group}>{choices('type', types)}</div>)}
      {heading('color')}{choices('color', Object.keys(COLORS), true)}
      {heading('pattern')}{choices('pattern', PATTERNS)}
      <p className="hint">Everything below is optional.</p>
      {(['brand', 'size', 'material'] as const).map((f) => text(f, f === 'material' ? 'From the label' : ''))}
    </Sheet>
  );
}
