import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOfferAmount } from '../app/offers.server.js';

test('an offer must be below the price and not silly low', () => {
  assert.equal(checkOfferAmount('$80', 100), 80);
  assert.equal(checkOfferAmount('79.999', 100), 80);
  assert.throws(() => checkOfferAmount('100', 100), /full price/);
  assert.throws(() => checkOfferAmount('', 100), /Enter your offer/);
  assert.throws(() => checkOfferAmount('10', 100), /too low/);
});
