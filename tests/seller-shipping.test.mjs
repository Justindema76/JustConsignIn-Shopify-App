import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { boxSizeOf, cleanShippingPrices, pricesReady, quoteCents, verifyShopifyHmac } from '../app/seller-shipping.server.js';

const prices = cleanShippingPrices({ envelope: '9', small: '12', medium: '18', large: '28', extraItem: '3' });

test('prices are only ready when every box has one', () => {
  assert.equal(pricesReady(prices), true);
  assert.equal(pricesReady(cleanShippingPrices({ envelope: 9 })), false);
  assert.equal(cleanShippingPrices({ small: '$12.50' }).small, 12.5);
});

test('box size: the box picked, or bigger when it is heavy', () => {
  assert.equal(boxSizeOf({ type: 'envelope', weightG: 200 }), 'envelope');
  assert.equal(boxSizeOf({ type: 'envelope', weightG: 1500 }), 'small');
  assert.equal(boxSizeOf({ type: 'custom', lengthCm: 35, widthCm: 25, heightCm: 15, weightG: 1000 }), 'medium');
  assert.equal(boxSizeOf(null, 300), 'envelope');
});

test('two sellers are two packages; one seller is one box plus extras', () => {
  const two = quoteCents([
    { sellerKey: 'nora', size: 'small', quantity: 1 },
    { sellerKey: 'derek', size: 'envelope', quantity: 1 },
  ], prices);
  assert.deepEqual(two, { cents: 2100, sellers: 2 });
  const one = quoteCents([
    { sellerKey: 'nora', size: 'small', quantity: 1 },
    { sellerKey: 'nora', size: 'medium', quantity: 2 },
  ], prices);
  assert.deepEqual(one, { cents: 1800 + 300 * 2, sellers: 1 });
});

test('only requests signed by Shopify are trusted', () => {
  const body = '{"rate":{}}';
  const good = crypto.createHmac('sha256', 'secret').update(body).digest('base64');
  assert.equal(verifyShopifyHmac(body, good, 'secret'), true);
  assert.equal(verifyShopifyHmac(body, good, 'other'), false);
  assert.equal(verifyShopifyHmac(body, '', 'secret'), false);
});
