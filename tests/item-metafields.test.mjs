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
  // Updating the page for an item leaves the banner as it is...
  assert.deepEqual(sellerCollectionValues({ city: 'Hamilton', province: 'ON', dateJoined: '2026-12-18' }), {
    ships_from: 'Hamilton, ON', joined: '2026-12-18', cover: undefined, cover_focus: undefined, theme: undefined, links: undefined,
    seller_type: '', business_name: '', shipping_policy: '', shipping_policy_url: '', returns_summary: '', returns_policy: '', returns_policy_url: '',
  });
  // ...and the seller's own profile save can clear it.
  assert.equal(sellerCollectionValues({ profileSaved: true }).cover, '');
  const full = sellerCollectionValues({ sellerApplication: {
    instagram: 'https://instagram.com/a', x: 'https://x.com/a', facebook: 'not a link', website: 'https://www.a.ca/',
    coverUrl: 'https://cdn.shopify.com/c.jpg', coverFocus: 'top', bannerTheme: 'ocean',
  } });
  assert.equal(full.cover, 'https://cdn.shopify.com/c.jpg');
  assert.equal(full.cover_focus, 'top');
  assert.equal(full.theme, 'ocean');
  assert.deepEqual(JSON.parse(full.links), [
    { type: 'instagram', url: 'https://instagram.com/a' },
    { type: 'x', url: 'https://x.com/a' },
    { type: 'website', url: 'https://www.a.ca/', label: 'a.ca' },
  ]);
});

test('takes offers: sellers choose, store items always do', async () => {
  const { itemProductValues } = await import('../app/item-metafields.server.js');
  assert.equal(itemProductValues({ source: 'seller', acceptOffers: true }).accepts_offers, 'Yes');
  assert.equal(itemProductValues({ source: 'seller' }).accepts_offers, 'No');
  assert.equal(itemProductValues({}).accepts_offers, 'Yes');
  assert.equal(itemProductValues({ takeOffers: false }).accepts_offers, 'No');
});

test('editing a listed item sends only the changed details to the product', async () => {
  const { setItemDetailFields } = await import('../app/item-metafields.server.js');
  const sent = { set: {}, cleared: [] };
  const admin = { graphql: async (query, { variables }) => {
    if (query.includes('mutation SetItemFields')) for (const field of variables.metafields) sent.set[field.key] = field.value;
    if (query.includes('mutation ClearItemFields')) sent.cleared.push(...variables.metafields.map((field) => field.key));
    return { json: async () => ({ data: { metafieldDefinitionCreate: {}, metafieldsSet: {}, metafieldsDelete: {} } }) };
  } };
  await setItemDetailFields(admin, 'gid://shopify/Product/1', { condition: 'Good', size: 'M', specifics: {} }, { condition: 'Good', size: '', specifics: { department: 'Kids', ageGroup: 'Pre-teens (10-12)' } }, 'details-test');
  assert.deepEqual(sent.set, { department: 'Kids', age_group: 'Pre-teens (10-12)' });
  assert.deepEqual(sent.cleared, ['size']);
});
