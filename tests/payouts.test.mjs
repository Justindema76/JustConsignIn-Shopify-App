/* global process, globalThis */
import test from 'node:test';
import assert from 'node:assert/strict';
import { payoutState, readDelivery } from '../app/lib/payoutRules.js';
import { checkedPayments, unpaidSales } from '../app/payouts.server.js';
import { clearPayment, connectPaypal, disconnectPaypal, openPayments, paypalStatus, refreshPayouts, sendPayouts } from '../app/paypal.server.js';

process.env.SHOPIFY_API_SECRET = 'test-secret';
const today = '2026-12-23';
const item = { itemNumber: '5-001', orderId: 'gid://shopify/Order/1' };
const order = (fulfillment, extra = {}) => ({
  returnStatus: 'NO_RETURN',
  lineItems: { nodes: [{ sku: '5-001', quantity: 1, currentQuantity: 1 }] },
  fulfillments: fulfillment ? [{ status: 'SUCCESS', createdAt: '2026-12-10T10:00:00Z', trackingInfo: [{ number: 'X1' }], fulfillmentLineItems: { nodes: [{ lineItem: { sku: '5-001' } }] }, ...fulfillment }] : [],
  ...extra,
});
const state = (shopifyOrder, { online = true, ...values } = {}) => {
  const result = payoutState({ ...item, ...values }, { online, delivery: readDelivery(item, shopifyOrder), returnDays: 7, today });
  return `${result.key}${result.readyOn ? ` ${result.readyOn}` : ''}`;
};

test('an online seller is only ready after delivery and the return window', () => {
  assert.equal(state(order(null)), 'waiting');
  assert.equal(state(order({ displayStatus: 'IN_TRANSIT' })), 'waiting');
  assert.equal(state(order({ displayStatus: 'DELIVERED', deliveredAt: '2026-12-20T15:00:00Z' })), 'waiting 2026-12-27');
  assert.equal(state(order({ displayStatus: 'DELIVERED', deliveredAt: '2026-12-16T15:00:00Z' })), 'ready');
  assert.equal(state(order({}), { payoutCheck: { deliveredAt: '2026-12-01' } }), 'ready');
});

test('sellers wait 30 days after delivery unless the store says otherwise', async () => {
  const { parseSellerProgram } = await import('../app/seller-program.server.js');
  assert.equal(parseSellerProgram(null).returnDays, 30);
  const wait = (deliveredAt) => payoutState(item, { online: true, delivery: readDelivery(item, order({ deliveredAt })), today }).key;
  assert.equal(wait('2026-11-24T15:00:00Z'), 'waiting');
  assert.equal(wait('2026-11-23T15:00:00Z'), 'ready');
});

test('anything doubtful is set aside, never ready', () => {
  const delivered = { displayStatus: 'DELIVERED', deliveredAt: '2026-12-01T15:00:00Z' };
  assert.equal(state(order(delivered, { cancelledAt: 'x' })), 'look');
  assert.equal(state(order(delivered, { returnStatus: 'RETURN_REQUESTED' })), 'look');
  assert.equal(state(order(delivered, { lineItems: { nodes: [{ sku: '5-001', quantity: 1, currentQuantity: 0 }] } })), 'look');
  assert.equal(state(order(delivered), { payoutCheck: { hold: true } }), 'look');
  assert.equal(state(order({ trackingInfo: [] })), 'look');
  assert.equal(state(order({ createdAt: '2026-11-20T10:00:00Z' })), 'look');
  assert.equal(state(null), 'look');
});

test('an in-store consignor is ready once it sells, unless it was refunded', () => {
  assert.equal(state(order(null), { online: false }), 'ready');
  assert.equal(state(null, { online: false }), 'ready');
  assert.equal(state(order(null, { cancelledAt: 'x' }), { online: false }), 'look');
});

test('the amounts and emails must match what was shown', () => {
  const people = [{ id: 'c1', firstName: 'A', lastName: 'B', sellerApplication: { payoutEmail: 'a@b.ca' } }];
  const rows = [{ itemId: 'i1', consignorId: 'c1', key: 'ready', amount: 10.1 }, { itemId: 'i2', consignorId: 'c1', key: 'waiting', amount: 5 }];
  const ask = (change) => () => checkedPayments([{ consignorId: 'c1', itemIds: ['i1'], total: 10.1, email: 'a@b.ca', ...change }], rows, people, { needEmail: true });
  assert.equal(ask({})()[0].total, 10.1);
  assert.throws(ask({ total: 10 }), /amount changed/);
  assert.throws(ask({ email: 'x@b.ca' }), /PayPal email/);
  assert.throws(ask({ itemIds: ['i1', 'i2'], total: 15.1 }), /Something changed/);
});

// Pretend storage with Shopify's "only if unchanged" rule.
function shop() {
  const saved = new Map();
  return {
    saved,
    async graphql(query, { variables }) {
      if (query.includes('metafieldsSet')) {
        const [entry] = variables.metafields;
        const now = saved.get(entry.key);
        if ((now?.compareDigest ?? null) !== entry.compareDigest) return { json: async () => ({ data: { metafieldsSet: { userErrors: [{ code: 'STALE_OBJECT', message: 'stale' }] } } }) };
        saved.set(entry.key, { value: entry.value, compareDigest: String(Number(now?.compareDigest || 0) + 1) });
        return { json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }) };
      }
      return { json: async () => ({ data: { currentAppInstallation: { id: 'app', metafield: saved.get(variables.key) || null } } }) };
    },
  };
}
// Pretend PayPal: pays each request id once, like the real one.
function paypal(options = {}) {
  const batches = new Map();
  const fake = { batches, status: 'SUCCESS', loseAnswer: false, refuse: null, posts: 0, ...options };
  globalThis.fetch = async (url, { method, headers, body }) => {
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (url.includes('oauth2')) return fake.badLogin ? reply(401, { error: 'invalid_client' }) : reply(200, { access_token: 't' });
    if (method === 'POST') {
      fake.posts += 1;
      if (fake.refuse) return reply(422, { name: fake.refuse });
      const id = headers['PayPal-Request-Id'];
      if (batches.has(id)) assert.equal(batches.get(id), body, 'a repeat must be identical');
      batches.set(id, body);
      if (fake.loseAnswer) throw new Error('timeout');
      return reply(201, { batch_header: { payout_batch_id: id } });
    }
    const id = url.match(/payouts\/([^?]+)/)[1];
    return reply(200, { batch_header: { batch_status: 'SUCCESS' }, items: JSON.parse(batches.get(id)).items.map((entry) => ({ transaction_id: 'T1', transaction_status: fake.status, payout_item: entry })) });
  };
  return fake;
}
const login = { mode: 'live', clientId: 'c'.repeat(40), secret: 's'.repeat(40) };
const payments = [{ consignor: { id: 'c1', number: 5, firstName: 'Ann', lastName: 'Lee' }, email: 'ann@x.ca', total: 37.5, items: [{ id: 'i1', amount: 37.5 }] }];
const send = (admin, change = {}) => sendPayouts(admin, { payments, currency: 'CAD', storeName: 'Shop', stillUnpaid: async () => true, ...change });
const realNow = Date.now;
const later = async (minutes, work) => {
  Date.now = () => realNow() + minutes * 60000;
  try { return await work(); } finally { Date.now = realNow; }
};

test('PayPal: the secret is never stored or shown in the clear', async () => {
  const admin = shop();
  paypal();
  await connectPaypal(admin, login);
  assert.ok(!admin.saved.get('account').value.includes(login.secret));
  assert.deepEqual(Object.keys(await paypalStatus(admin)).sort(), ['clientIdEnd', 'connected', 'connectedAt', 'mode']);
  paypal({ badLogin: true });
  await assert.rejects(connectPaypal(shop(), login), /did not accept/);
});

test('PayPal: a sale is marked paid only once the money arrived, and once', async () => {
  const admin = shop();
  const fake = paypal({ status: 'PENDING' });
  await connectPaypal(admin, login);
  await send(admin);
  await assert.rejects(send(admin), /already being paid/);
  await assert.rejects(disconnectPaypal(admin), /on their way/);
  const recorded = [];
  const record = async (payment, reference) => recorded.push([payment.consignorId, payment.total, reference]);
  await refreshPayouts(admin, record);
  assert.deepEqual(recorded, []);
  fake.status = 'SUCCESS';
  await refreshPayouts(admin, record);
  await refreshPayouts(admin, record);
  assert.deepEqual(recorded, [['c1', 37.5, 'T1']]);
  assert.equal(fake.batches.size, 1);
  assert.deepEqual(await openPayments(admin), []);
});

test('PayPal: two people clicking at once pay once', async () => {
  const admin = shop();
  const fake = paypal();
  await connectPaypal(admin, login);
  const results = await Promise.allSettled([send(admin), send(admin)]);
  assert.equal(results.filter((entry) => entry.status === 'fulfilled').length, 1);
  assert.equal(fake.batches.size, 1);
});

test('PayPal: a lost answer is asked again, not paid again', async () => {
  const admin = shop();
  const fake = paypal({ loseAnswer: true });
  await connectPaypal(admin, login);
  assert.deepEqual(await send(admin), { unsure: true });
  await assert.rejects(send(admin), /already being paid/);
  await assert.rejects(clearPayment(admin, (await openPayments(admin))[0].id), /PayPal has this/);
  fake.loseAnswer = false;
  let paid = 0;
  await later(5, () => refreshPayouts(admin, async () => { paid += 1; }));
  assert.deepEqual([paid, fake.batches.size, fake.posts], [1, 1, 2]);
});

test('PayPal: refused, failed and just-paid sales go back on the list', async () => {
  const admin = shop();
  const fake = paypal({ refuse: 'INSUFFICIENT_FUNDS' });
  await connectPaypal(admin, login);
  await assert.rejects(send(admin), /not enough money/);
  assert.deepEqual(await openPayments(admin), []);
  fake.refuse = null;
  await assert.rejects(send(admin, { stillUnpaid: async () => false }), /just paid/);
  assert.equal(fake.batches.size, 0);
  fake.status = 'RETURNED';
  await send(admin);
  await refreshPayouts(admin, async () => assert.fail('not paid'));
  assert.equal((await openPayments(admin))[0].state, 'failed');
  fake.status = 'SUCCESS';
  await send(admin);
  assert.equal((await openPayments(admin)).length, 1);
});

test('PayPal: a test payout never marks a sale paid', async () => {
  const admin = shop();
  paypal();
  await connectPaypal(admin, { ...login, mode: 'test' });
  await send(admin);
  await refreshPayouts(admin, async () => assert.fail('a test must not mark paid'));
  const [payment] = await openPayments(admin);
  assert.equal(payment.state, 'tested');
  await clearPayment(admin, payment.id);
  assert.deepEqual(await openPayments(admin), []);
});

test('the pay list reads delivery from the orders, in the store\'s time', async () => {
  const admin = { graphql: async (query) => ({ json: async () => ({ data: query.includes('StoreTime')
    ? { shop: { ianaTimezone: 'America/Toronto' } }
    : { nodes: [{ id: item.orderId, ...order({ displayStatus: 'DELIVERED', deliveredAt: '2020-01-02T02:00:00Z' }) }] } }) }) };
  const { rows } = await unpaidSales(admin, {
    consignors: [{ id: 'c1', customerId: '9', commissionPct: 75 }],
    items: [{ ...item, id: 'i1', consignorId: 'c1', status: 'Sold', salePrice: 100, commissionPct: 75 }, { id: 'i2', consignorId: 'c1', status: 'Available' }],
    sellerProgram: { returnDays: 7 },
  });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].key, rows[0].amount, rows[0].deliveredAt], ['ready', 75, '2020-01-01']);
});

test('a seller\'s own shipping time wins over the store\'s', async () => {
  const { cleanSellerApplication, shipDaysFor } = await import('../app/lib/recordDetails.js');
  const program = { shipWithinDays: 3 };
  assert.equal(shipDaysFor({ sellerApplication: cleanSellerApplication({ shipWithinDays: 14 }) }, program), 14);
  assert.equal(shipDaysFor({ details: { sellerApplication: cleanSellerApplication({}) } }, program), 3);
  assert.equal(shipDaysFor(null, program), 3);
  assert.equal(cleanSellerApplication({ shipWithinDays: 90 }).shipWithinDays, 30);
});
