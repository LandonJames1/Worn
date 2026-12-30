import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Idea, Unowned } from '../../shared/plans';
import type { Product } from '../../shared/shop';
import { api } from './api';
import type { Closet } from './api';
import { BuyView } from './chat';
import { Browser, askClaude, inCloset } from './closet';
import type { Shared } from './closet';
import { Drawn, Figure, WornPicture } from './figure';
import { EVERYTHING } from './filter';
import { PlansHead, asWorn, find } from './outfits';
import { QuickRow, Tile, message, plural } from './ui';
import { saveWish } from './wishes';

export const saveIdea = ({ id, name, note, itemIds, unowned }: Omit<Idea, 'createdAt'>) => api('/ideas/save', { id, name, note, itemIds, unowned });

// The pieces to get for an outfit, each with photos from stores and a place on the wish list. A wish has the same id as the piece.
export function ToGet({ unowned, itemIds, closet, offline, look, reload, say, extra }: {
  unowned: Unowned[]; itemIds: string[]; look: (piece: Unowned) => Promise<void>; extra?: (piece: Unowned) => ReactNode;
} & Pick<Shared, 'closet' | 'offline' | 'reload' | 'say'>) {
  const [busy, setBusy] = useState(false);
  const wish = async ({ id, name, search, products }: Unowned) => {
    setBusy(true);
    try {
      await saveWish({ id, name, note: '', search, itemIds: find(closet, itemIds).map((i) => i.id), products });
      await reload();
      say({ text: 'Added to wish list' });
    } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  return (
    <div className="toget">
      {unowned.map((u) => (
        <BuyView key={u.id} buy={{ name: u.name, note: 'Not owned', search: u.search, itemIds: [], found: u.products ?? undefined }} again closet={closet} offline={offline} look={() => look(u)}
          end={<>{extra?.(u)}{closet.wishes.some((w) => w.id === u.id) ? <a className="button" href="#/wishes">Open wish list</a>
            : <button className="button" disabled={busy || offline} onClick={() => void wish(u)}>Add to wish list</button>}</>} />
      ))}
    </div>
  );
}

// Looks for one piece in stores. What is found is kept with the idea and the wish, so it is not paid for twice.
export async function findPiece(piece: Unowned, closet: Closet, update: Shared['update']): Promise<Product[]> {
  const { products, spent } = await api<{ products: Product[]; spent: number }>('/products', { search: piece.search });
  update((c) => (c.ai ? { ...c, ai: { ...c.ai, spent } } : c));
  if (products.length) {
    const idea = closet.ideas.find((i) => i.unowned.some((u) => u.id === piece.id));
    const wish = closet.wishes.find((w) => w.id === piece.id);
    if (idea) await saveIdea({ ...idea, unowned: idea.unowned.map((u) => (u.id === piece.id ? { ...u, products } : u)) });
    if (wish) await saveWish({ ...wish, products });
  }
  return products;
}

export function IdeasPage({ closet, offline, chat, say }: Shared) {
  return (
    <>
      <PlansHead closet={closet} on="ideas" />
      {!offline && closet.ai?.ready && <div className="finder"><button className="main wide" onClick={() => askClaude({ chat, say }, 'Give me 2 or 3 outfits that include something I don’t own yet.')}>New ideas</button></div>}
      {closet.ideas.length ? (
        <div className="grid cols2">
          {closet.ideas.map((i) => (
            <button key={i.id} className="tile" aria-label={`${i.name}, ${i.unowned.length} not owned`} onClick={() => { location.hash = `#/idea/${i.id}`; }}>
              <span className="stage"><Figure items={asWorn(find(closet, i.itemIds))} unowned={i.unowned} /></span>
              <span className="caption"><b>{i.name}</b><span>{i.unowned.length} not owned</span></span>
            </button>
          ))}
        </div>
      ) : <div className="empty"><p>No ideas yet.</p></div>}
    </>
  );
}

export function IdeaPage({ idea, closet, offline, reload, update, say }: Shared & { idea: Idea }) {
  const [busy, setBusy] = useState(false);
  const items = asWorn(find(closet, idea.itemIds));
  const fill = (u: Unowned) => { location.hash = `#/idea/${idea.id}/${u.id}`; };
  const look = async (piece: Unowned) => {
    try {
      const found = await findPiece(piece, closet, update);
      if (found.length) await reload();
      else say({ text: 'No photos found' });
    } catch (e) { say({ text: message(e) }); }
  };
  return (
    <>
      <h1 className="mid"><span>{idea.name}</span></h1>
      {!offline && <QuickRow busy={busy} actions={[{ name: 'Delete', icon: 'trash', danger: true, run: async () => {
        if (!confirm('Delete this idea? Your clothes stay in the closet.')) return;
        setBusy(true);
        try {
          await api('/ideas/delete', { id: idea.id });
          location.hash = '#/ideas';
          await reload();
        } catch (e) { say({ text: message(e) }); setBusy(false); }
      } }]} />}
      {idea.note && <p className="pad">{idea.note}</p>}
      <div className="worn"><WornPicture items={items} unowned={idea.unowned} /></div>
      <div className="grid cols2">
        {idea.unowned.map((u) => (
          <button key={u.id} className="tile" disabled={offline} aria-label={`${u.name}, not owned`} onClick={() => fill(u)}>
            <span className="stage inset"><Drawn piece={u} /></span><span className="caption"><b>{u.name}</b><span>Not owned</span></span>
          </button>
        ))}
        {items.map((i) => <Tile key={i.id} item={i} onClick={() => { location.hash = `#/item/${i.id}`; }} />)}
      </div>
      <ToGet unowned={idea.unowned} itemIds={idea.itemIds} closet={closet} offline={offline} look={look} reload={reload} say={say}
        extra={(u) => <button className="button" disabled={offline} onClick={() => fill(u)}>I own this now</button>} />
    </>
  );
}

// Picks the real piece that takes the place of a drawn one.
export function FillPage({ idea, piece, closet, reload, say }: Shared & { idea: Idea; piece: Unowned }) {
  const choices = inCloset(closet).filter((i) => !idea.itemIds.includes(i.id));
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState({ ...EVERYTHING, type: choices.some((i) => i.type === piece.type) ? [piece.type] : [] });
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1 className="mid"><span>{piece.name}</span></h1>
      {choices.length
        ? <Browser items={choices} view={view} setView={setView} picked={picked ? [picked] : []} onTap={(id) => setPicked(picked === id ? null : id)} />
        : <div className="empty"><p>Nothing else is in your closet.</p></div>}
      <div className="actions" role="toolbar" aria-label="Save or cancel">
        <a className="button" href={`#/idea/${idea.id}`}>Cancel</a>
        <button className="main" disabled={busy || !picked} onClick={async () => {
          setBusy(true);
          try {
            const { left } = await api<{ left: number }>('/ideas/fill', { id: idea.id, unownedId: piece.id, itemId: picked });
            await reload();
            location.replace(left ? `#/idea/${idea.id}` : `#/outfit/${idea.id}`);
            say({ text: left ? `${plural(left, 'piece')} left` : 'Now an outfit' });
          } catch (e) { say({ text: message(e) }); setBusy(false); }
        }}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </>
  );
}
