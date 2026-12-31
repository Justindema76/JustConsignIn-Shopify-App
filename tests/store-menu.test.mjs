import test from 'node:test';
import assert from 'node:assert/strict';
import { addMenuTypes, cleanMenu, cleanUrl, defaultMenu, keepPictures, syncCategories, MenuError } from '../app/store-menu.server.js';

test('links must be store paths or web addresses', () => {
  assert.equal(cleanUrl('/collections/shoes'), '/collections/shoes');
  assert.equal(cleanUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(cleanUrl('javascript:alert(1)'), '');
  assert.equal(cleanUrl('//evil.com'), '');
});

test('a new store gets every category, Deals and Sell with us', () => {
  const menu = defaultMenu(['Clothing', 'Home & Kitchen']);
  assert.deepEqual(menu.map((item) => item.title), ['Shop all', 'Clothing', 'Home & Kitchen', 'Deals', 'Under $250', 'My account', 'How it works', 'FAQ', 'Sell with us', 'Consign with us']);
  assert.equal(menu[2].collection, 'home-and-kitchen');
  assert.equal(menu[3].highlight, true);
  assert.equal(menu[3].inDrawer, false);
  assert.deepEqual(menu[1].children.map((group) => group.heading), ['Type', 'Age', 'For', 'Shop by']);
  assert.equal(menu[1].children[1].links[0].url, '/collections/clothing?filter.p.m.item.age_group=Baby%20%280-2%29');
  assert.deepEqual(cleanMenu(menu).length, 10);
  const withPages = defaultMenu([{ name: 'Signed stuff', kind: 'memorabilia' }]);
  assert.deepEqual(withPages[1].children.map((group) => group.heading), ['Type', 'Sport', 'Signed', 'Shop by']);
  assert.equal(withPages.at(-1).title, 'Consign with us');
  assert.ok(withPages.some((item) => item.title === 'FAQ'));
});

test('categories added and removed in Settings follow into the menu', () => {
  const menu = defaultMenu(['Clothing', 'Shoes']);
  menu.push({ title: 'FAQ', url: '/pages/faq', inBar: false, inDrawer: true, children: [] });
  const next = syncCategories(menu, ['Clothing', 'Books']);
  const titles = next.map((item) => item.title);
  assert.ok(titles.includes('Books'));
  assert.ok(!titles.includes('Shoes'));
  assert.ok(titles.includes('FAQ'));
  assert.equal(titles.indexOf('Books'), titles.indexOf('Clothing') + 1);
});

test('broken items are refused or tidied', () => {
  assert.throws(() => cleanMenu([{ title: 'Nowhere', url: '' }]), MenuError);
  const [item] = cleanMenu([{ title: ' Art ', url: '/collections/art', children: [{ heading: 'Type', links: [{ title: 'Prints', url: 'bad' }, { title: 'Paintings', url: '/collections/art?x=1' }] }] }]);
  assert.equal(item.title, 'Art');
  assert.equal(item.children[0].links.length, 1);
});

test('a picked picture is kept, and only from the store\'s own files', () => {
  const image = 'https://cdn.shopify.com/s/files/1/a.jpg?v=1';
  const [item] = cleanMenu([{ title: 'Shoes', url: '/collections/shoes', image, children: [{ heading: 'For', links: [
    { title: 'Men', url: '/m', image },
    { title: 'Women', url: '/w', noImage: true },
    { title: 'Kids', url: '/k', image: 'https://example.com/a.jpg' },
    { title: 'Boots', url: '/b', image: 'https://cdn.shopify.com/a.jpg" onload="x' },
  ] }] }]);
  assert.equal(item.image, image);
  assert.deepEqual(item.children[0].links, [{ title: 'Men', url: '/m', image }, { title: 'Women', url: '/w', noImage: true }, { title: 'Kids', url: '/k' }, { title: 'Boots', url: '/b' }]);
});

test('starting over and adding types keep the pictures', () => {
  const image = 'https://cdn.shopify.com/s/files/1/a.jpg';
  const before = defaultMenu(['Clothing']);
  before[1].image = image;
  before[1].children[0].links[0].image = image;
  before[1].children[0].links[1].noImage = true;
  const after = cleanMenu(keepPictures(defaultMenu(['Clothing', 'Shoes']), before));
  assert.equal(after[1].image, image);
  assert.equal(after[1].children[0].links[0].image, image);
  assert.equal(after[1].children[0].links[1].noImage, true);
  assert.equal(after[2].image, undefined);
  assert.equal(addMenuTypes(after, [{ handle: 'clothing', type: 'Capes' }])[1].children[0].links[0].image, image);
});
