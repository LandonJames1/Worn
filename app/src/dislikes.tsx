import { useState } from 'react';
import { MOST_REASON, REASONS } from '../../shared/plans';
import type { Dislike } from '../../shared/plans';
import { api } from './api';
import type { Shared } from './closet';
import { WornPicture } from './figure';
import { asWorn, find } from './outfits';
import { message } from './ui';

export const saveDislike = ({ id, name, reason, itemIds, missing, unowned }: Omit<Dislike, 'createdAt'>) => api('/dislikes/save', { id, name, reason, itemIds, missing, unowned });

// Why an outfit is not for them: one tap, or their own words. Saying nothing is fine too.
export function Why({ dislike, disabled, save, undo }: { dislike: Dislike; disabled: boolean; save: (reason: string | null) => Promise<void>; undo: () => Promise<void> }) {
  const { reason } = dislike;
  const own = reason && !REASONS.includes(reason) ? reason : '';
  const [typed, setTyped] = useState(own);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<void>) => { setBusy(true); await work(); setBusy(false); };
  const off = disabled || busy;
  const mine = typed.trim();
  return (
    <div className="why" role="group" aria-label="Why not">
      <div className="not"><b>Not for me</b><button className="word" disabled={off} onClick={() => void act(undo)}>Undo</button></div>
      <div className="choices">
        {REASONS.map((r) => <button key={r} className="choice" aria-pressed={reason === r} disabled={off} onClick={() => void act(async () => { await save(reason === r ? null : r); setTyped(''); })}>{r}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (mine !== own) void act(() => save(mine || null)); }}>
        <input value={typed} maxLength={MOST_REASON} aria-label="Another reason" placeholder="Another reason" enterKeyHint="done" disabled={disabled} onChange={(e) => setTyped(e.target.value)} />
        {mine !== own && <button className="main" disabled={off}>Save</button>}
      </form>
    </div>
  );
}

export function DislikesPage({ closet, reload, say, offline }: Shared) {
  const [busy, setBusy] = useState(false);
  const remove = async (d: Dislike) => {
    setBusy(true);
    try {
      await api('/dislikes/delete', { id: d.id });
      await reload();
      say({ text: 'Removed', undo: () => saveDislike(d) });
    } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  return (
    <>
      <h1><span>Disliked outfits</span></h1>
      <div className="wishes">
        {closet.dislikes.map((d) => (
          <section key={d.id} className="look" aria-label={d.name ?? 'Outfit'}>
            <h2>{d.name ?? 'Outfit'}</h2>
            {d.reason && <p>{d.reason}</p>}
            <div className="suggested"><WornPicture items={asWorn(find(closet, d.itemIds))} unowned={d.unowned} /></div>
            <button className="button" disabled={busy || offline} onClick={() => void remove(d)}>Remove</button>
          </section>
        ))}
      </div>
      {!closet.dislikes.length && <div className="empty"><p>No disliked outfits.</p></div>}
    </>
  );
}
