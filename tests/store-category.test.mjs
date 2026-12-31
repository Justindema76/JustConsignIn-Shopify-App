import test from 'node:test';
import assert from 'node:assert/strict';
import { SELL_CATEGORIES, guessKind, storeCategoryFor } from '../app/lib/recordDetails.js';

const categories = SELL_CATEGORIES.map((name) => ({ name, kind: guessKind(name) }));

test('a product is matched to the store category it belongs in', () => {
  const pick = (...hints) => storeCategoryFor(categories, hints);
  assert.equal(pick('Jackets'), 'Clothing');
  assert.equal(pick('Shorts'), 'Clothing');
  assert.equal(pick('Hats'), 'Accessories');
  assert.equal(pick('Cookware'), 'Home & Kitchen');
  assert.equal(pick('Other', 'Sandals'), 'Shoes');
  assert.equal(pick('Books'), 'Books');
  assert.equal(pick('', 'Print Books'), 'Books');
  assert.equal(pick('Other', 'Sneakers'), 'Shoes');
  assert.equal(pick('Handbags & Accessories'), 'Accessories');
  assert.equal(pick('', undefined, 'Something odd'), '');
  assert.equal(storeCategoryFor([{ name: 'Shoes', kind: 'shoes' }], ['Books']), '');
  assert.equal(storeCategoryFor(undefined, ['Books']), '');
});
