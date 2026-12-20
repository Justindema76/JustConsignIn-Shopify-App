import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTracking, fulfillItem, itemShipping, loadOrders, shipByDate } from '../app/seller-orders.server.js';

const ITEM = { itemNumber: '6-003', dateSold: '2026-12-17', orderName: '#1001', details: {} };
const ORDER = {
  id: 'gid://shopify/Order/1',
  name: '#1001',
  cancelledAt: null,
  shippingAddress: { name: 'Pat Buyer', address1: '1 Main St', city: 'Toronto', provinceCode: 'ON', zip: 'M1M 1M1', country: 'Canada' },
  fulfillmentOrders: { nodes: [
    { id: 'gid://shopify/FulfillmentOrder/9', status: 'OPEN', lineItems: { nodes: [
      { id: 'gid://shopify/FulfillmentOrderLineItem/1', remainingQuantity: 1, lineItem: { id: 'L1', sku: 'OTHER-1' } },
      { id: 'gid://shopify/FulfillmentOrderLineItem/2', remainingQuantity: 1, lineItem: { id: 'L2', sku: '6-003' } },
    ] } },
  ] },
  fulfillments: [],
};

test('ship-by date adds the store days', () => {
  assert.equal(shipByDate('2026-12-17', 3), '2026-12-20');
  assert.equal(shipByDate('', 3), '');
});

test('item to ship shows the address and ship-by date, late after it', () => {
  const s = itemShipping(ITEM, ORDER, { shipWithinDays: 3, today: '2026-12-18' });
  assert.equal(s.status, 'to_ship');
  assert.equal(s.shipBy, '2026-12-20');
  assert.deepEqual(s.address, ['Pat Buyer', '1 Main St', 'Toronto ON M1M 1M1', 'Canada']);
  assert.equal(itemShipping(ITEM, ORDER, { shipWithinDays: 3, today: '2026-12-21' }).status, 'late');
});

test('no address when the app cannot read it', () => {
  const s = itemShipping(ITEM, { ...ORDER, shippingAddress: undefined }, { addressAllowed: false, today: '2026-12-18' });
  assert.equal(s.address, null);
  assert.equal(s.addressHidden, true);
});

test('shipped and cancelled come from the order', () => {
  const shipped = { ...ORDER, fulfillments: [{ status: 'SUCCESS', createdAt: '2026-12-18T10:00:00Z', trackingInfo: [{ company: 'Canada Post', number: '1234567890', url: 'https://t.example/1' }], fulfillmentLineItems: { nodes: [{ lineItem: { sku: '6-003' } }] } }] };
  const s = itemShipping(ITEM, shipped, {});
  assert.equal(s.status, 'shipped');
  assert.equal(s.tracking, '1234567890');
  assert.equal(s.shippedAt, '2026-12-18');
  assert.equal(s.address, null);
  const other = { ...ORDER, fulfillments: [{ status: 'SUCCESS', trackingInfo: [], fulfillmentLineItems: { nodes: [{ lineItem: { sku: 'OTHER-1' } }] } }] };
  assert.equal(itemShipping(ITEM, other, { today: '2026-12-18' }).status, 'to_ship');
  assert.equal(itemShipping(ITEM, { ...ORDER, cancelledAt: '2026-12-18' }, {}).status, 'cancelled');
});

test('tracking input is checked', () => {
  assert.match(cleanTracking({ carrier: '', tracking: '123456' }).problem, /carrier/);
  assert.match(cleanTracking({ carrier: 'Other', tracking: '123456' }).problem, /carrier name/);
  assert.match(cleanTracking({ carrier: 'UPS', tracking: '12' }).problem, /tracking/);
  assert.deepEqual(cleanTracking({ carrier: 'UPS', tracking: '1Z 999 AA1 0123456784' }), { carrier: 'UPS', tracking: '1Z999AA10123456784' });
  assert.deepEqual(cleanTracking({ carrier: 'Other', otherCarrier: 'Canpar', tracking: 'D123456' }), { carrier: 'Canpar', tracking: 'D123456' });
});

function mockAdmin(reply) {
  const calls = [];
  return {
    calls,
    graphql: async (query, { variables }) => {
      calls.push({ query, variables });
      return { json: async () => reply(query, variables, calls.length) };
    },
  };
}

test('marking shipped fulfills only the seller item and emails the buyer', async () => {
  const admin = mockAdmin(() => ({ data: { fulfillmentCreate: { fulfillment: { id: 'gid://shopify/Fulfillment/5', trackingInfo: [{ company: 'UPS', number: '1Z999', url: 'https://ups/1Z999' }] }, userErrors: [] } } }));
  const result = await fulfillItem(admin, ITEM, ORDER, { carrier: 'UPS', tracking: '1Z999' });
  const input = admin.calls[0].variables.fulfillment;
  assert.equal(input.notifyCustomer, true);
  assert.deepEqual(input.lineItemsByFulfillmentOrder, [{ fulfillmentOrderId: 'gid://shopify/FulfillmentOrder/9', fulfillmentOrderLineItems: [{ id: 'gid://shopify/FulfillmentOrderLineItem/2', quantity: 1 }] }]);
  assert.equal(result.trackingUrl, 'https://ups/1Z999');
  await assert.rejects(fulfillItem(admin, { ...ITEM, itemNumber: 'nope' }, ORDER, { carrier: 'UPS', tracking: '1Z999' }), /already marked shipped/);
});

test('missing permission gives a plain message', async () => {
  const admin = mockAdmin(() => ({ errors: [{ message: 'Access denied for fulfillmentCreate field.' }] }));
  await assert.rejects(fulfillItem(admin, ITEM, ORDER, { carrier: 'UPS', tracking: '1Z999' }), /has not turned on shipping/);
});

test('orders load without the address when addresses are not allowed', async () => {
  const admin = mockAdmin((query) => (query.includes('shippingAddress')
    ? { errors: [{ message: 'This app is not approved to access the Order object shippingAddress field.' }] }
    : { data: { nodes: [{ id: 'gid://shopify/Order/1', name: '#1001' }] } }));
  const { orders, addressAllowed } = await loadOrders(admin, ['gid://shopify/Order/1', 'bad']);
  assert.equal(addressAllowed, false);
  assert.equal(orders.get('gid://shopify/Order/1').name, '#1001');
});

import { catchUpSales, orderWebhookUri, webhookShape } from '../app/order-sync.server.js';

test('order webhook address comes from the app address', () => {
  assert.equal(orderWebhookUri('https://app.example.com/'), 'https://app.example.com/webhooks/orders/paid');
  assert.equal(orderWebhookUri(''), '');
});

test('missed sales: only unsold items found in paid orders are recorded', async () => {
  const order = { id: 'gid://shopify/Order/7', name: '#1002', processedAt: '2026-12-17T23:29:00Z', sourceName: 'shopify_draft_order', lineItems: { nodes: [
    { sku: '6-003', quantity: 1, originalUnitPriceSet: { shopMoney: { amount: '75.00' } }, totalDiscountSet: { shopMoney: { amount: '0.00' } }, product: { id: 'gid://shopify/Product/5' } },
    { sku: 'NOT-OURS', quantity: 1, originalUnitPriceSet: { shopMoney: { amount: '5.00' } }, totalDiscountSet: { shopMoney: { amount: '0' } }, product: null },
  ] } };
  assert.equal(webhookShape(order).line_items[0].product_id, '5');
  const upserts = [];
  const admin = mockAdmin((query, variables) => {
    if (query.includes('PaidOrdersForCatchUp')) return { data: { orders: { nodes: [order] } } };
    if (query.includes('PaidConsignmentItem')) return { data: { item: { id: 'x', handle: variables.handle.handle, fields: [{ key: 'status', jsonValue: 'Active' }, { key: 'shopify_product', jsonValue: 'gid://shopify/Product/5', reference: { id: 'gid://shopify/Product/5', status: 'DRAFT' } }] } } };
    if (query.includes('RecordConsignmentSale')) { upserts.push(variables); return { data: { metaobjectUpsert: { metaobject: { id: 'x' }, userErrors: [] } } }; }
    throw new Error('unexpected ' + query.slice(0, 40));
  });
  const recorded = await catchUpSales(admin, [{ itemNumber: '6-003', status: 'Active' }, { itemNumber: '6-001', status: 'Sold', orderId: 'gid://shopify/Order/1' }]);
  assert.equal(recorded, 1);
  assert.equal(upserts[0].handle.handle, '6-003');
  assert.ok(upserts[0].metaobject.fields.some((f) => f.key === 'order_id' && f.value === 'gid://shopify/Order/7'));
  assert.equal(await catchUpSales(admin, [{ itemNumber: '6-001', status: 'Sold' }]), 0);
});

test('a voided label is dropped so a new one can be bought', () => {
  const labelled = { ...ITEM, details: { shipment: { labelId: 'gid://shopify/ShippingLabel/5', labelUrl: 'https://label.example/5', labelBoughtAt: '2026-12-18', labelCost: 9.94 } } };
  const voided = { ...ORDER, fulfillments: [{ status: 'CANCELLED', createdAt: '2026-12-18T10:00:00Z', trackingInfo: [{ number: '999' }], fulfillmentLineItems: { nodes: [{ lineItem: { sku: '6-003' } }] } }] };
  const s = itemShipping(labelled, voided, { today: '2026-12-18' });
  assert.equal(s.status, 'to_ship');
  assert.equal(s.labelId, '');
  assert.equal(s.labelUrl, '');
  assert.equal(s.labelCost, 0);
  assert.equal(s.labelVoided, true);
  const live = { ...voided, fulfillments: [{ ...voided.fulfillments[0], status: 'SUCCESS' }] };
  const kept = itemShipping(labelled, live, {});
  assert.equal(kept.status, 'shipped');
  assert.equal(kept.labelUrl, 'https://label.example/5');
});
