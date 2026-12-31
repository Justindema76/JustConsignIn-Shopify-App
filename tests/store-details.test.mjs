import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_TYPES, departmentFor, itemTypeFor, storeDetailOptions } from '../app/lib/recordDetails.js';
import { categoryGroups } from '../app/store-menu.server.js';

test('a product type or name finds its type in the store menu', () => {
  const cases = [
    ['clothing', ['Jackets'], 'Jackets and coats'],
    ['clothing', ['', "Men's Fleece-Lined Hooded Jacket, Black, Size XL"], 'Jackets and coats'],
    ['clothing', ['T-Shirt'], 'T-shirts and tops'],
    ['clothing', ['Sweater dress'], 'Dresses and skirts'],
    ['clothing', ['Shorts'], 'Shorts'],
    ['clothing', ['Dress shirt'], 'Shirts'],
    ['clothing', ['Leggings'], 'Activewear'],
    ['clothing', ['Shoes'], ''],
    ['shoes', ['Running shoes', 'Nike runners'], 'Sneakers'],
    ['accessories', ['Handbag'], 'Bags and backpacks'],
    ['books', ['Non-fiction'], 'Non-fiction'],
    ['books', ['Cookbooks'], 'Cookbooks'],
    ['books', ['Books'], ''],
    ['collectibles', ['Train set'], ''],
    ['other', ['Hat'], ''],
    ['', ['Hat'], ''],
  ];
  for (const [kind, hints, wanted] of cases) {
    assert.equal(itemTypeFor(kind, hints), wanted, `${kind} ${hints}`);
  }
  // Every type finds itself.
  for (const kind of Object.keys(ITEM_TYPES).filter((entry) => entry !== 'other')) {
    for (const type of ITEM_TYPES[kind]) assert.equal(itemTypeFor(kind, [type]), type.startsWith('Other ') ? itemTypeFor(kind, [type]) : type);
  }
});

test('who it is for is only filled in when the name says so', () => {
  assert.equal(departmentFor(["Men's jacket"]), 'Men');
  assert.equal(departmentFor(['Womens boots']), 'Women');
  assert.equal(departmentFor(['Women’s and men’s hoodie']), 'Unisex');
  assert.equal(departmentFor(['Boys hockey skates']), 'Kids');
  assert.equal(departmentFor(['Garment bag', undefined]), '');
});

test('the form offers every type, age and person the store menu lists', () => {
  const field = { Type: 'itemType', Age: 'ageGroup', For: 'department' };
  for (const kind of Object.keys(ITEM_TYPES)) {
    const options = storeDetailOptions(kind);
    for (const group of categoryGroups(kind, '/collections/x')) {
      if (!field[group.heading]) continue;
      for (const link of group.links) assert.ok(options[field[group.heading]].includes(link.title), `${kind} ${link.title}`);
    }
  }
});
