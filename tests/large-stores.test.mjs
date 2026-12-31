// Stores with more records than Shopify returns at once (250).
import test from 'node:test';
import assert from 'node:assert/strict';
import { askShopify, consignorRecordIds, everyRecord, throttleWait } from '../app/all-records.server.js';
import { loadPortalForViewing, loadSellerPortal } from '../app/seller-portal.server.js';
import { allOffers } from '../app/offers.server.js';
import { allQuestions } from '../app/questions.server.js';
import { freshLabelLinks, loadOrders } from '../app/seller-orders.server.js';

const reply = (body) => ({ json: async () => body });
const THROTTLED = { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] };

const consignor = (n) => ({ id: `c${n}`, handle: `consignor-${n}`, fields: [{ key: 'number', jsonValue: n }, { key: 'first_name', jsonValue: `Person ${n}` }] });
const item = (n) => ({ id: `i${n}`, handle: `item-${n}`, fields: [{ key: 'item_number', jsonValue: `item-${n}` }, { key: 'consignor', jsonValue: `c${n}` }, { key: 'description', jsonValue: `Thing ${n}` }] });
const message = (n) => ({ id: `m${n}`, handle: `m-${n}`, fields: [{ key: 'item_handle', value: `item-${n}` }, { key: 'consignor', value: `c${n}` }], field: { value: `c${n % 2}` } });
const many = (count, make) => Array.from({ length: count }, (_, index) => make(index + 1));

// Hands records over 250 at a time, like Shopify.
function bigStore({ consignors = 0, items = 0, messages = 0 } = {}) {
  const lists = { consignor: many(consignors, consignor), consignment_item: many(items, item), jci_offer: many(messages, message), jci_question: many(messages, message) };
  const calls = [];
  const page = (type, after) => {
    const start = Number(after || 0);
    const list = lists[type];
    return { nodes: list.slice(start, start + 250), pageInfo: { hasNextPage: start + 250 < list.length, endCursor: String(start + 250) } };
  };
  return {
    calls,
    graphql: async (query, { variables = {} } = {}) => {
      if (/ctiveSubscriptions/.test(query)) return reply({ data: { currentAppInstallation: { activeSubscriptions: [{ id: 's', name: 'Marketplace', status: 'ACTIVE' }] } } });
      if (/metaobjectDefinitionByType/.test(query)) return reply({ data: { metaobjectDefinitionByType: { id: 'd' } } });
      if (/metaobjectDefinitionUpdate/.test(query)) return reply({ data: { metaobjectDefinitionUpdate: { userErrors: [] } } });
      calls.push({ query, variables });
      if (/query SellerPortal/.test(query)) {
        return reply({ data: { shop: { name: 'Big Store', currencyCode: 'CAD' }, consignors: page('consignor'), items: page('consignment_item') } });
      }
      const type = variables.type || query.match(/metaobjects\(type: "(\w+)"/)[1];
      return reply({ data: { metaobjects: page(type, variables.after) } });
    },
  };
}

test('a big store gets every consignor and item', async () => {
  const store = bigStore({ consignors: 251, items: 760 });
  const portal = await loadSellerPortal(store);
  assert.equal(portal.consignors.length, 251);
  assert.equal(portal.items.length, 760);
  assert.equal(portal.items.at(-1).itemNumber, 'item-760');
  assert.equal(store.calls.length, 1 + 1 + 3);
});

test('a store that fits on one page makes one request', async () => {
  const store = bigStore({ consignors: 250, items: 250 });
  assert.equal((await loadSellerPortal(store)).items.length, 250);
  assert.equal(store.calls.length, 1);
});

test('offers and questions past the first 250 are listed with their items', async () => {
  const store = bigStore({ consignors: 600, items: 600, messages: 600 });
  const { offers } = await allOffers(store, 'big-offers');
  const questions = await allQuestions(store, 'big-questions');
  assert.deepEqual([offers.length, offers.at(-1).title], [600, 'Thing 600']);
  assert.deepEqual([questions.length, questions.at(-1).title], [600, 'Thing 600']);
});

test('deleting a consignor finds their offers on every page', async () => {
  const ids = await consignorRecordIds(bigStore({ messages: 600 }), 'jci_offer', 'c1');
  assert.equal(ids.length, 300);
  assert.equal(ids.at(-1), 'm599');
});

test('a list that cannot be finished fails instead of coming back short', async () => {
  const stuck = { graphql: async () => reply({ data: { metaobjects: { nodes: [{ id: 'a' }], pageInfo: { hasNextPage: true, endCursor: 'same' } } } }) };
  await assert.rejects(everyRecord(stuck, 'query'), /did not return all/);
  let count = 0;
  const breaks = { graphql: async () => {
    count += 1;
    return reply(count === 1 ? { data: { metaobjects: { nodes: [{ id: 'a' }], pageInfo: { hasNextPage: true, endCursor: '1' } } } } : { errors: [{ message: 'Internal error' }] });
  } };
  await assert.rejects(everyRecord(breaks, 'query'), /Internal error/);
});

test('a record that moves between pages is listed once', async () => {
  const pages = [
    { nodes: [{ id: 'a' }, { id: 'b' }], pageInfo: { hasNextPage: true, endCursor: '1' } },
    { nodes: [{ id: 'b' }, { id: 'c' }], pageInfo: { hasNextPage: false } },
  ];
  const nodes = await everyRecord({ graphql: async () => reply({ data: { metaobjects: pages.shift() } }) }, 'query');
  assert.deepEqual(nodes.map((node) => node.id), ['a', 'b', 'c']);
});

test('waits and asks again when Shopify says to slow down', async () => {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  const cost = { requestedQueryCost: 500, throttleStatus: { currentlyAvailable: 200, restoreRate: 100 } };
  // The Shopify library throws GraphQL errors; a plain reply is handled too.
  const answers = [
    () => { throw Object.assign(new Error('Throttled'), { body: { errors: { message: 'Throttled', graphQLErrors: THROTTLED.errors }, extensions: { cost } } }); },
    () => reply(THROTTLED),
    () => reply({ data: { ok: true } }),
  ];
  assert.deepEqual(await askShopify({ graphql: async () => answers.shift()() }, 'query', {}, { wait }), { ok: true });
  assert.deepEqual(waits, [3000, 2000]);
  assert.equal(throttleWait(null, 50), 10000);
});

test('other errors are not retried, and slowing down does not go on forever', async () => {
  let calls = 0;
  const wait = async () => {};
  const fail = (body) => ({ graphql: async () => { calls += 1; return reply(body); } });
  await assert.rejects(askShopify(fail({ errors: [{ message: 'Access denied' }] }), 'query', {}, { wait }), /Access denied/);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(askShopify(fail(THROTTLED), 'query', {}, { wait }), /Throttled/);
  assert.equal(calls, 8);
});

test('orders and labels are looked up a few at a time', async () => {
  const sizes = [];
  let denied = 0;
  const admin = { graphql: async (query, { variables }) => {
    sizes.push(variables.ids.length);
    if (/shippingAddress/.test(query)) { denied += 1; return reply({ errors: [{ message: 'Access denied for shippingAddress' }] }); }
    return reply({ data: { nodes: variables.ids.map((id) => ({ id, shippingDocuments: [{ documentType: 'LABEL', url: 'https://label.test' }] })) } });
  } };
  const { orders, addressAllowed } = await loadOrders(admin, many(300, (n) => `gid://shopify/Order/${n}`));
  assert.deepEqual([orders.size, addressAllowed, denied], [300, false, 1]);
  await freshLabelLinks(admin, many(300, (n) => `gid://shopify/ShippingLabel/${n}`));
  assert.ok(Math.max(...sizes) <= 15);
});

test('product pages reuse a big store\'s records for a minute, never a small one\'s', async () => {
  const big = bigStore({ consignors: 1, items: 251 });
  await loadPortalForViewing(big, 'big-view');
  await loadPortalForViewing(big, 'big-view');
  assert.equal(big.calls.length, 2);
  const small = bigStore({ consignors: 1, items: 1 });
  await loadPortalForViewing(small, 'small-view');
  await loadPortalForViewing(small, 'small-view');
  assert.equal(small.calls.length, 2);
});
