export type Outfit = { id: string; name: string | null; createdAt: string; itemIds: string[] };
export type Trip = {
  id: string; destination: string; startDate: string | null; endDate: string | null; createdAt: string;
  outfitIds: string[]; itemIds: string[]; packedIds: string[];
};
export type Plans = { outfits: Outfit[]; trips: Trip[] };

// Everything to pack for a trip. An item used in two outfits, or also added on its own, appears once.
export function packingIds(trip: Trip, outfits: Outfit[]): string[] {
  const fromOutfits = trip.outfitIds.flatMap((id) => outfits.find((o) => o.id === id)?.itemIds ?? []);
  return [...new Set([...fromOutfits, ...trip.itemIds])];
}
