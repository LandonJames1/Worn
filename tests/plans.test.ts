import { expect, test } from 'vitest';
import { packingIds } from '../shared/plans';

test('an item in two outfits, or also added on its own, is packed once', () => {
  const outfit = (id: string, itemIds: string[]) => ({ id, name: null, createdAt: '', itemIds });
  const trip = { id: 't', destination: 'Rome', startDate: null, endDate: null, createdAt: '', packedIds: [], outfitIds: ['a', 'b', 'gone'], itemIds: ['jeans', 'hat'] };
  expect(packingIds(trip, [outfit('a', ['tee', 'jeans']), outfit('b', ['shirt', 'jeans']), outfit('c', ['coat'])])).toEqual(['tee', 'jeans', 'shirt', 'hat']);
});
