import test from 'node:test';
import assert from 'node:assert/strict';
import { toggled, productGid, customerNumber, parseProductList } from '../app/watchlist.server.js';

test('watch list adds to the top, removes, and never duplicates', () => {
  const a = 'gid://shopify/Product/1', b = 'gid://shopify/Product/2';
  assert.deepEqual(toggled([a], b, true), [b, a]);
  assert.deepEqual(toggled([b, a], a, true), [a, b]);
  assert.deepEqual(toggled([b, a], b, false), [a]);
});

test('only real product and customer ids are accepted', () => {
  assert.equal(productGid('123'), 'gid://shopify/Product/123');
  assert.equal(productGid('gid://shopify/Product/9'), 'gid://shopify/Product/9');
  assert.equal(productGid('gid://shopify/Order/9'), '');
  assert.equal(customerNumber('42'), '42');
  assert.equal(customerNumber('42; drop'), '');
  assert.deepEqual(parseProductList('["gid://shopify/Product/1","x"]'), ['gid://shopify/Product/1']);
  assert.deepEqual(parseProductList('nope'), []);
});
