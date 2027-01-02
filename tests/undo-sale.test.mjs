import test from 'node:test';
import assert from 'node:assert/strict';
import { clearProductStock, restoreProductStock } from '../app/seller-stock.server.js';
import { canUndoSale } from '../app/lib/consignmentHelpers.js';
import { itemDetails, parseItemDetails } from '../app/lib/recordDetails.js';

// A product whose stock the fake Shopify really changes.
function store(stock) {
  const levels = { ...stock };
  return {
    levels,
    graphql: async (query, { variables } = {}) => ({ json: async () => {
      if (query.includes('SellerStockLevels')) {
        return { data: { product: { variants: { nodes: [{ inventoryItem: { id: 'item', inventoryLevels: { nodes: Object.entries(levels).map(([id, n]) => ({
          id: `level-${id}`, location: { id }, quantities: [{ name: 'available', quantity: n }],
        })) } } }] } } } };
      }
      for (const entry of variables.input.quantities) {
        assert.equal(entry.changeFromQuantity, levels[entry.locationId]);
        levels[entry.locationId] = entry.quantity;
      }
      return { data: { inventorySetQuantities: { userErrors: [] } } };
    } }),
  };
}

test('undoing a sale puts back exactly the stock that was taken', async () => {
  const admin = store({ a: 0, b: 2 });
  const { taken } = await clearProductStock(admin, 'p');
  assert.deepEqual(admin.levels, { a: 0, b: 0 });
  const saved = parseItemDetails(itemDetails({ stockTaken: taken })).stockTaken;
  assert.equal((await restoreProductStock(admin, 'p', { taken: saved })).restored, true);
  assert.deepEqual(admin.levels, { a: 0, b: 2 });
});

test('a sale marked before stock was recorded puts one back, once', async () => {
  const admin = store({ a: 0, b: 0 });
  await restoreProductStock(admin, 'p', { quantity: 1, locationId: 'b' });
  assert.deepEqual(admin.levels, { a: 0, b: 1 });
  await restoreProductStock(admin, 'p', { quantity: 1, locationId: 'b' });
  assert.deepEqual(admin.levels, { a: 0, b: 1 });
});

test('only an unpaid sale marked by hand can be undone', () => {
  const sale = { status: 'Sold', dateSold: '2027-01-01', saleSource: 'Manual' };
  assert.equal(canUndoSale(sale), true);
  assert.equal(canUndoSale({ ...sale, paidOut: true }), false);
  assert.equal(canUndoSale({ ...sale, orderId: 'gid://shopify/Order/1', saleSource: 'Online' }), false);
  assert.equal(canUndoSale({ status: 'Available', saleSource: '' }), false);
});
