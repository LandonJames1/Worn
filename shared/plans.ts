import type { Product } from './shop';

export type Outfit = { id: string; name: string | null; createdAt: string; itemIds: string[] };
export type Trip = {
  id: string; destination: string; startDate: string | null; endDate: string | null; createdAt: string;
  outfitIds: string[]; itemIds: string[]; packedIds: string[];
};
// One time an outfit was worn. The pieces are what it had that day. outfitId is null once the outfit is deleted.
export const RATINGS = { loved: 'Loved it', fine: 'Fine', no: 'Not for me' } as const;
export type Rating = keyof typeof RATINGS;
export type Wear = { id: string; outfitId: string | null; name: string | null; wornOn: string; rating: Rating | null; createdAt: string; itemIds: string[] };
// Something to buy that the owner wants to remember. products are what was found in stores, or null if nobody looked yet.
export type Wish = { id: string; name: string; note: string; search: string; createdAt: string; itemIds: string[]; products: Product[] | null };
// An outfit Claude suggested that is not for them. missing is how many of its pieces were deleted since.
export const REASONS: string[] = ['Colors clash', 'Pieces don’t go together', 'Too dressy', 'Too casual', 'Just don’t like it'];
export const MOST_REASON = 300;
export type Dislike = { id: string; name: string | null; reason: string | null; createdAt: string; itemIds: string[]; missing: number };
export type Plans = { outfits: Outfit[]; trips: Trip[]; wears: Wear[]; wishes: Wish[]; dislikes: Dislike[] };

// How often each item was worn, and the last day.
export function timesWorn(wears: Wear[]) {
  const worn = new Map<string, { times: number; last: string }>();
  for (const w of wears) for (const id of w.itemIds) {
    const was = worn.get(id);
    worn.set(id, { times: (was?.times ?? 0) + 1, last: was && was.last > w.wornOn ? was.last : w.wornOn });
  }
  return worn;
}

// Everything to pack for a trip. An item used in two outfits, or also added on its own, appears once.
export function packingIds(trip: Trip, outfits: Outfit[]): string[] {
  const fromOutfits = trip.outfitIds.flatMap((id) => outfits.find((o) => o.id === id)?.itemIds ?? []);
  return [...new Set([...fromOutfits, ...trip.itemIds])];
}
