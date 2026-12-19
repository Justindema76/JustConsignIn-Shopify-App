import test from 'node:test';
import assert from 'node:assert/strict';
import { salePrice, saleRecordHandle } from '../app/order-sales.server.js';
import { cleanQuantity, itemDetails, parseItemDetails } from '../app/lib/recordDetails.js';
import { wasPrice } from '../app/seller-listing.server.js';

test('quantity is 1 unless the seller said more, and at most 99', () => {
  assert.equal(cleanQuantity(undefined), 1);
  assert.equal(cleanQuantity('0'), 1);
  assert.equal(cleanQuantity('3'), 3);
  assert.equal(cleanQuantity(250), 99);
  assert.equal(parseItemDetails(itemDetails({ quantity: 4 })).quantity, 4);
  assert.equal(parseItemDetails(itemDetails({})).quantity, 1);
});

test('a sale is paid for every unit the order bought', () => {
  assert.equal(salePrice({ quantity: 1, price: '50.00', total_discount: '0' }), '50.00');
  assert.equal(salePrice({ quantity: 2, price: '50.00', total_discount: '10.00' }), '90.00');
});

test('each order makes its own sale record', () => {
  assert.equal(saleRecordHandle('12-003', 'gid://shopify/Order/987'), '12-003-sale-987');
});

test('lowering the price shows the old price crossed out', () => {
  assert.equal(wasPrice(495, 400, null), '495.00');
  assert.equal(wasPrice(400, 350, 495), '495.00');
  assert.equal(wasPrice(400, 495, 495), null);
  assert.equal(wasPrice(400, 450, null), null);
});

import { recordSoldItem } from '../app/order-sales.server.js';

function fakeAdmin(reply) {
  const calls = [];
  return {
    calls,
    graphql: async (query, { variables } = {}) => {
      calls.push({ query, variables });
      return { json: async () => reply(query, variables) };
    },
  };
}

test('a sale on a listing of 3 gets its own record and the listing stays up', async () => {
  const listing = { id: 'gid://shopify/Metaobject/1', handle: '6-010', fields: [
    { key: 'item_number', jsonValue: '6-010' },
    { key: 'status', jsonValue: 'Available' },
    { key: 'price', jsonValue: '40.00' },
    { key: 'notes', jsonValue: JSON.stringify({ schema: 'consignment-product-details-v1', quantity: 3, source: 'seller' }) },
    { key: 'shopify_product', jsonValue: 'gid://shopify/Product/5', reference: { id: 'gid://shopify/Product/5', status: 'ACTIVE' } },
  ] };
  const admin = fakeAdmin((query, variables) => {
    if (query.includes('PaidConsignmentItem')) return { data: { item: variables.handle.handle === '6-010' ? listing : null } };
    if (query.includes('ConsignmentStockLeft')) return { data: { product: { id: 'gid://shopify/Product/5', totalInventory: 1 } } };
    if (query.includes('RecordConsignmentSale')) return { data: { metaobjectUpsert: { metaobject: { id: 'y' }, userErrors: [] } } };
    throw new Error('unexpected ' + query.slice(0, 50));
  });
  const result = await recordSoldItem(admin, { admin_graphql_api_id: 'gid://shopify/Order/44', name: '#1044' }, { sku: '6-010', quantity: 2, price: '40.00', total_discount: '0' });
  assert.equal(result.split, true);
  const saved = admin.calls.find((call) => call.query.includes('RecordConsignmentSale')).variables;
  assert.equal(saved.handle.handle, '6-010-sale-44');
  const value = (key) => saved.metaobject.fields.find((f) => f.key === key)?.value;
  assert.equal(value('sale_price'), '80.00');
  assert.equal(JSON.parse(value('notes')).soldFrom, '6-010');
  assert.ok(!admin.calls.some((call) => call.query.includes('RetireSoldConsignmentProduct')));
});

test('the edit form shows only the seller’s own words', async () => {
  const { sellerWords } = await import('../app/seller-portal.server.js');
  assert.equal(sellerWords('Nice shoes.\n\nCondition: Like new\nSize: 10'), 'Nice shoes.');
  assert.equal(sellerWords('Nice shoes.'), 'Nice shoes.');
});
