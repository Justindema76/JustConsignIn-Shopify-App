import test from 'node:test';
import assert from 'node:assert/strict';
import { buttonsFor, parseStoreButtons, productKind, STORE_BUTTONS_DEFAULTS } from '../app/store-buttons.server.js';
import { makeOffer, allOffers } from '../app/offers.server.js';
import { askQuestion } from '../app/questions.server.js';
import { productButtons } from '../app/product-buttons.server.js';

const online = { details: { customerId: '7' } };

test('a product with no record is the store\'s own', () => {
  assert.equal(productKind(null, null), 'own');
  assert.equal(productKind({}, online), 'seller');
  assert.equal(productKind({}, { details: {} }), 'consigned');
});

test('own products get no offer or question button until the store turns them on', () => {
  const usual = buttonsFor(STORE_BUTTONS_DEFAULTS, { kind: 'own' });
  assert.deepEqual([usual.offer, usual.ask, usual.watch], [false, false, true]);
  const on = buttonsFor({ ownOffers: true, ownQuestions: true }, { kind: 'own' });
  assert.deepEqual([on.offer, on.ask, on.askLabel], [true, true, 'Ask the store']);
});

test('sellers choose offers per item, and the store can turn them all off', () => {
  assert.equal(buttonsFor({}, { kind: 'seller', takesOffers: false }).offer, false);
  assert.equal(buttonsFor({}, { kind: 'seller', takesOffers: true }).offer, true);
  assert.equal(buttonsFor({ offers: false }, { kind: 'seller', takesOffers: true }).offer, false);
  assert.equal(buttonsFor({}, { kind: 'seller' }).askLabel, 'Ask the seller');
  assert.equal(buttonsFor({}, { kind: 'consigned' }).offer, true);
});

test('nothing to offer on when sold, or on your own item', () => {
  assert.equal(buttonsFor({}, { kind: 'consigned', forSale: false }).offer, false);
  assert.equal(buttonsFor({}, { kind: 'seller', takesOffers: true, isOwnItem: true }).ask, false);
});

test('unreadable settings fall back to the usual ones', () => {
  assert.deepEqual(parseStoreButtons('{'), STORE_BUTTONS_DEFAULTS);
  assert.deepEqual(parseStoreButtons(''), STORE_BUTTONS_DEFAULTS);
});

// A pretend store with one product of its own and no consignors.
function store(shop, buttons, takesOffers) {
  const saved = [];
  const product = { id: 'gid://shopify/Product/1', title: 'A book', handle: 'a-book', status: 'ACTIVE', totalInventory: 1, takesOffers: takesOffers ? { value: takesOffers } : null, featuredMedia: null, variants: { nodes: [{ id: 'v', price: '20.00' }] } };
  return {
    saved,
    graphql: async (query, { variables } = {}) => {
      let data = {};
      if (/activeSubscriptions/.test(query)) data = { currentAppInstallation: { activeSubscriptions: [{ id: 's', name: 'Marketplace', status: 'ACTIVE', test: true, lineItems: [] }] } };
      else if (/StoreButtons/.test(query)) data = { shop: { id: 'shop', name: 'My Store', metafield: { value: JSON.stringify(buttons) } } };
      else if (/SellerPortal/.test(query)) data = { shop: { name: 'My Store', currencyCode: 'CAD' }, consignors: { nodes: [] }, items: { nodes: [] } };
      else if (/product\(id/.test(query)) data = { product };
      else if (/metaobjectUpsert/.test(query)) { saved.push(variables); data = { metaobjectUpsert: { userErrors: [] } }; }
      else if (/metaobjectDefinitionByType/.test(query)) data = { metaobjectDefinitionByType: { id: 'd' } };
      else if (/query (Offers|Questions)/.test(query)) data = { metaobjects: { nodes: saved.map((entry) => ({ handle: entry.handle.handle, fields: entry.metaobject.fields, product: { reference: product } })) } };
      else if (/query Watchlist/.test(query)) data = { metaobjectByHandle: null };
      return { json: async () => ({ data }) };
    },
  };
}

test('an offer on the store\'s own product is refused when off and saved when on', async () => {
  const offer = { productId: '1', amount: '15', email: 'sam@example.com', name: 'Sam Lee' };
  await assert.rejects(makeOffer(store('off'), '5', offer, 'off.myshopify.com'), /store is not taking offers/);
  await assert.rejects(askQuestion(store('off'), '5', { productId: '1', question: 'Any marks inside?' }, 'off.myshopify.com'), /not taking questions/);
  const on = store('on', { ownOffers: true, ownQuestions: true });
  assert.deepEqual(await makeOffer(on, '5', offer, 'on.myshopify.com'), { amount: 15 });
  const { offers } = await allOffers(on, 'on.myshopify.com');
  assert.deepEqual([offers[0].title, offers[0].ownProduct, offers[0].productUrl], ['A book', true, '/products/a-book']);
  await askQuestion(store('on', { ownQuestions: true }), '5', { productId: '1', question: 'Any marks inside?' }, 'on.myshopify.com');
});

test('the product page is told what to show', async () => {
  const state = await productButtons(store('on', { ownOffers: true }), { productId: '1', customerId: '', shop: 'on.myshopify.com' });
  assert.deepEqual([state.offer, state.ask, state.watch, state.soldBy, state.signedIn], [true, false, true, 'My Store', false]);
});

test('a product set to take no offers shows no button and refuses one, whatever the store settings say', async () => {
  const on = { ownOffers: true, ownQuestions: true };
  const state = await productButtons(store('on', on, 'No'), { productId: '1', customerId: '', shop: 'on.myshopify.com' });
  assert.deepEqual([state.offer, state.ask, state.watch], [false, true, true]);
  await assert.rejects(makeOffer(store('on', on, 'no '), '5', { productId: '1', amount: '15', email: 'sam@example.com' }, 'on.myshopify.com'), /not taking offers/);
  assert.equal((await productButtons(store('on', on, 'Yes'), { productId: '1', customerId: '', shop: 'on.myshopify.com' })).offer, true);
  // Yes on a product doesn't beat the store turning offers off.
  assert.equal((await productButtons(store('on', {}, 'Yes'), { productId: '1', customerId: '', shop: 'on.myshopify.com' })).offer, false);
  // An online seller's own choice is not the store's to overrule here.
  assert.equal(buttonsFor({}, { kind: 'seller', takesOffers: true, offersOff: true }).offer, true);
  assert.equal(buttonsFor({}, { kind: 'consigned', offersOff: true }).offer, false);
});
