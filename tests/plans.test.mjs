import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, itemLimit, planAllows } from '../app/billing.server.js';

test('each plan unlocks the right features', () => {
  assert.equal(planAllows('FREE', 'shopify'), false);
  assert.equal(planAllows('FREE', 'marketplace'), false);
  assert.equal(planAllows('TIER2', 'shopify'), true);
  assert.equal(planAllows('TIER2', 'marketplace'), false);
  assert.equal(planAllows('MARKETPLACE', 'shopify'), true);
  assert.equal(planAllows('MARKETPLACE', 'marketplace'), true);
  assert.equal(planAllows(null, 'marketplace'), false);
});

test('only the Free plan has an item limit', () => {
  assert.equal(itemLimit('FREE'), 50);
  assert.equal(itemLimit('TIER1'), null);
  assert.equal(itemLimit('MARKETPLACE'), null);
});

test('the pricing page shows Free, $29 and $49', () => {
  assert.deepEqual(['FREE', 'TIER2', 'MARKETPLACE'].map((key) => [PLANS[key].displayName, PLANS[key].amount]),
    [['Free', 0], ['Shopify', 29], ['Marketplace', 49]]);
});
