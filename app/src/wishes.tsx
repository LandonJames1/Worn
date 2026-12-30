import { useState } from 'react';
import type { Product } from '../../shared/shop';
import type { Wish } from '../../shared/plans';
import { api } from './api';
import { BuyView } from './chat';
import type { Shared } from './closet';
import { message } from './ui';

export const saveWish = ({ id, name, note, search, itemIds, products }: Omit<Wish, 'createdAt'>) => api('/wishes/save', { id, name, note, search, itemIds, products });

export function WishesPage({ closet, update, reload, say, offline }: Shared) {
  const [busy, setBusy] = useState(false);
  const look = async (wish: Wish) => {
    try {
      const { products, spent } = await api<{ products: Product[]; spent: number }>('/products', { search: wish.search });
      update((c) => ({ ...c, ai: c.ai && { ...c.ai, spent }, wishes: c.wishes.map((w) => (w.id === wish.id ? { ...w, products } : w)) }));
      // Kept, so the same photos are not paid for again.
      if (products.length) await saveWish({ ...wish, products });
    } catch (e) { say({ text: message(e) }); }
  };
  const remove = async (wish: Wish) => {
    setBusy(true);
    try {
      await api('/wishes/delete', { id: wish.id });
      await reload();
      say({ text: 'Removed', undo: () => saveWish(wish) });
    } catch (e) { say({ text: message(e) }); }
    setBusy(false);
  };
  return (
    <>
      <h1><span>Wish list</span></h1>
      <div className="wishes">
        {closet.wishes.map((w) => (
          <BuyView key={w.id} buy={{ ...w, found: w.products ?? undefined }} again closet={closet} offline={offline} look={() => look(w)}
            end={<button className="button" disabled={busy || offline} onClick={() => void remove(w)}>Remove</button>} />
        ))}
      </div>
      {!closet.wishes.length && <div className="empty"><p>Your wish list is empty.</p></div>}
    </>
  );
}
