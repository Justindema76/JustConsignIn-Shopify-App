import test from 'node:test';
import assert from 'node:assert/strict';
import { itemProductValues, sellerCollectionValues, ITEM_PRODUCT_FIELDS } from '../app/item-metafields.server.js';

test('item details become product fields for the details table and filters', () => {
  const values = itemProductValues({
    condition: 'Like new', size: '10', brand: 'Nike', source: 'seller',
    specifics: { kind: 'shoes', colours: ['Black', 'White'], flaws: 'None', features: 'Air sole\nOriginal laces',
      retailPrice: 180, department: 'Men', sizeSystem: 'US', originalBox: 'Yes', material: 'Leather' },
  }, { customerId: 'gid://shopify/Customer/1' });
  assert.equal(values.condition, 'Like new');
  assert.equal(values.size, '10 (US)');
  assert.equal(values.colour, 'Black, White');
  assert.equal(values.original_retail, '180.00');
  assert.equal(values.fulfillment, 'Ships from seller');
  assert.equal(values.features, 'Air sole\nOriginal laces');
  assert.equal(values.original_box, 'Yes');
  for (const key of Object.keys(values)) assert.ok(ITEM_PRODUCT_FIELDS.some((f) => f.key === key), key);
});

test('in-store items say In store; clothing measurements are listed', () => {
  const values = itemProductValues({ condition: 'Good', specifics: { kind: 'clothing', chest: 52, sleeve: 60 } }, { number: 1 });
  assert.equal(values.fulfillment, 'In store');
  assert.equal(values.measurements, 'Chest, pit to pit: 52 cm\nSleeve: 60 cm');
});

test('seller shop page fields', () => {
  assert.deepEqual(sellerCollectionValues({ city: 'Hamilton', province: 'ON', dateJoined: '2026-12-18' }), { ships_from: 'Hamilton, ON', joined: '2026-12-18' });
});

test('takes offers: sellers choose, store items always do', async () => {
  const { itemProductValues } = await import('../app/item-metafields.server.js');
  assert.equal(itemProductValues({ source: 'seller', acceptOffers: true }).accepts_offers, 'Yes');
  assert.equal(itemProductValues({ source: 'seller' }).accepts_offers, 'No');
  assert.equal(itemProductValues({}).accepts_offers, 'Yes');
});
