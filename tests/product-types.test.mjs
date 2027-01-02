import test from 'node:test';
import assert from 'node:assert/strict';
import { productTypeFor, typeName } from '../app/lib/recordDetails.js';
import { fillStock, addMenuBrands, defaultMenu, addMenuTypes, categoryGroups, categoryItem, cleanMenu, updateTypeLinks } from '../app/store-menu.server.js';
import { keepProductTypes, takeSoldOutOfMenu, storeBrands, storeProductTypes, typeToCopy } from '../app/product-types.server.js';

const categories = [{ name: 'Clothing', kind: 'clothing' }, { name: 'Books', kind: 'books' }];
const product = (productType, itemType, category) => ({ productType, itemType: itemType && { value: itemType }, category: category && { value: category } });

test('a category name is not a type', () => {
  assert.equal(typeName('Books', 'books'), '');
  assert.equal(typeName('Programming', 'Books'), 'Programming');
  assert.equal(typeName(null, 'Books'), '');
});

test('the type filled in prefers one the store already uses', () => {
  assert.equal(productTypeFor('clothing', ['jackets', 'Warm jacket'], ['Jackets']), 'Jackets');
  assert.equal(productTypeFor('clothing', ['', 'Warm jacket'], ['Jackets']), 'Jackets and coats');
  assert.equal(productTypeFor('books', ['Woodworking', 'How to carve']), 'Woodworking');
  assert.equal(productTypeFor('books', [undefined, 'How to carve']), '');
});

test('old types are copied only over nothing or a category', () => {
  assert.equal(typeToCopy(product('Books', 'Programming', 'Books'), categories), 'Programming');
  assert.equal(typeToCopy(product('', 'Shorts', 'Clothing'), categories), 'Shorts');
  assert.equal(typeToCopy(product('Jackets', 'Jackets and coats', 'Clothing'), categories), '', 'typed in Shopify, so it stays');
  assert.equal(typeToCopy(product('Vintage parkas by hand', 'Shorts', 'Clothing'), categories), '');
  assert.equal(typeToCopy(product('Books', '', 'Books'), categories), '');
  assert.equal(typeToCopy(product('Shorts', 'Shorts', 'Clothing'), categories), '');
  assert.equal(typeToCopy(product('Books', 'Programming', 'Books'), categories, ['books']), '', 'an automated collection uses it');
});

test('type links use Shopify product types, in new and saved menus', () => {
  assert.equal(categoryGroups('books', '/collections/books')[0].links[0].url, '/collections/books?filter.p.product_type=First%20editions');
  const old = [{ title: 'Books', url: '/collections/books', children: [{ heading: 'Type', links: [{ title: 'Fiction', url: '/collections/books?filter.p.m.item.item_type=Fiction' }] }] }];
  const next = updateTypeLinks(old);
  assert.equal(next.outdated, true);
  assert.equal(next.items[0].children[0].links[0].url, '/collections/books?filter.p.product_type=Fiction');
  assert.equal(updateTypeLinks(next.items).outdated, false);
});

test('a new type is added once, before Other, and stays out when removed', () => {
  const menu = [categoryItem('Books')];
  const types = [{ handle: 'books', type: 'Programming' }, { handle: 'shoes', type: 'Clogs' }];
  const added = cleanMenu(addMenuTypes(menu, types));
  const titles = added[0].children[0].links.map((link) => link.title);
  assert.deepEqual(titles.slice(-2), ['Programming', 'Other books']);
  assert.equal(addMenuTypes(added, types), null);
  added[0].children[0].links = added[0].children[0].links.filter((link) => link.title !== 'Programming');
  assert.equal(addMenuTypes(cleanMenu(added), types), null);
  const custom = addMenuTypes([categoryItem('Clocks')], [{ handle: 'clocks', type: 'Wall clocks' }]);
  assert.equal(custom[0].children[0].heading, 'Type');
});

function fakeStore({ productTypes, menu, smart = [], refuse = false }) {
  const store = { mark: '', saved: null, products: productTypes, menu };
  store.graphql = async (query, { variables }) => {
    const reply = (data) => ({ json: async () => ({ data }) });
    if (query.includes('ProductTypesCopied {')) return reply({ shop: { id: 'gid://shopify/Shop/1', name: 'My shop', metafield: { value: store.mark } } });
    if (query.includes('MarkProductTypesCopied')) { store.mark = variables.metafields[0].value; return reply({ metafieldsSet: { userErrors: [] } }); }
    if (query.includes('CollectionsByType')) return reply({ collections: { nodes: smart.map((condition) => ({ ruleSet: { rules: [{ column: 'TYPE', condition }] } })), pageInfo: {} } });
    if (query.includes('ProductTypesInUse')) {
      const at = Number(variables.after || 0);
      return reply({ products: { nodes: store.products.slice(at, at + 1), pageInfo: { hasNextPage: at + 1 < store.products.length, endCursor: String(at + 1) } } });
    }
    if (query.includes('SetProductType')) {
      if (refuse) return reply({ productUpdate: { userErrors: [{ message: 'no' }] } });
      store.products.find((entry) => entry.id === variables.product.id).productType = variables.product.productType;
      return reply({ productUpdate: { userErrors: [] } });
    }
    if (query.includes('SoldOut(')) return reply({ nodes: store.products.filter((entry) => variables.ids.includes(entry.id)) });
    if (query.includes('StoreBrands')) return reply({ shop: { name: 'My shop' }, productVendors: { nodes: store.products.map((entry) => entry.vendor || '') } });
    if (query.includes('StoreProductTypes')) return reply({ productTypes: { nodes: store.products.map((entry) => entry.productType) } });
    if (query.includes('MenuDefinition(')) return reply({ metaobjectDefinitionByType: { id: 'd', access: { storefront: 'PUBLIC_READ' } } });
    if (query.includes('StoreMenu(') && query.includes('metaobjectByHandle')) return reply({ metaobjectByHandle: { id: 'm', field: { value: JSON.stringify(store.menu) } } });
    if (query.includes('SaveStoreMenu')) { store.menu = JSON.parse(variables.metaobject.fields[0].value); return reply({ metaobjectUpsert: { userErrors: [] } }); }
    throw new Error(`Unexpected ${query}`);
  };
  return store;
}
const books = () => [
  { id: '1', tags: ['Books'], ...product('Books', 'Programming', 'Books') },
  { id: '2', tags: ['books'], ...product('Poetry', '', '') },
  { id: '3', tags: [], ...product('Mugs', '', '') },
];

test('opening the app copies old types over and fills the menu', async () => {
  const store = fakeStore({ productTypes: books(), menu: [categoryItem('Books')] });
  assert.deepEqual(await keepProductTypes(store, categories, 'one'), { changed: 1, failed: 0, types: 2 });
  assert.deepEqual(store.products.map((entry) => entry.productType), ['Programming', 'Poetry', 'Mugs']);
  const titles = store.menu[0].children[0].links.map((link) => link.title);
  assert.ok(titles.includes('Programming') && titles.includes('Poetry') && !titles.includes('Mugs'));
  assert.equal(store.mark, 'v1');
  assert.deepEqual(await keepProductTypes(store, categories, 'one'), { skipped: true });
  assert.deepEqual(await storeProductTypes(store, categories), ['Programming', 'Poetry', 'Mugs']);
});

test('a refused change is tried again next time', async () => {
  const store = fakeStore({ productTypes: books(), menu: [categoryItem('Books')], refuse: true });
  assert.equal((await keepProductTypes(store, categories, 'two')).failed, 1);
  assert.equal(store.mark, '');
});

test('brands saved in Shopify go into the menu, most items first', async () => {
  const item = (id, vendor) => ({ id, tags: ['Clothing'], vendor, ...product('Clothing', '', 'Clothing') });
  const store = fakeStore({ productTypes: [item('1', 'Aldus'), item('2', 'Penguin'), item('3', 'penguin'), item('4', 'My Shop'), item('5', "Jo's finds"), item('6', 'Consignment'), { ...item('7', 'Ikea'), tags: [] }, { ...item('8', 'Sold Out'), tracksInventory: true, totalInventory: 0 }, { ...item('9', 'Hidden'), status: 'DRAFT' }], menu: [categoryItem('Clothing')] });
  await keepProductTypes(store, categories, 'brands', ["Jo's Finds"]);
  const groups = store.menu[0].children;
  assert.deepEqual(groups.map((group) => group.heading), ['Type', 'Age', 'For', 'Brands', 'Shop by']);
  assert.deepEqual(groups[3].links.map((link) => link.title), ['Penguin', 'Aldus']);
  assert.equal(groups[3].links[0].url, '/collections/clothing?filter.p.vendor=Penguin');
  assert.deepEqual(await storeBrands(store), ['Aldus', 'Hidden', 'Ikea', "Jo's finds", 'penguin', 'Penguin', 'Sold Out'].sort((a, b) => a.localeCompare(b)));
});

test('a brand taken out of the menu stays out', () => {
  const brands = [{ handle: 'clothing', brand: 'Penguin' }];
  const [menu] = cleanMenu(addMenuBrands([categoryItem('Clothing')], brands));
  assert.equal(addMenuBrands([menu], brands), null);
  menu.children = menu.children.filter((group) => group.heading !== 'Brands');
  assert.equal(addMenuBrands(cleanMenu([menu]), brands), null);
});

test('books show no brands until the owner turns them on', () => {
  const brands = [{ handle: 'books', brand: 'Penguin', image: 'https://cdn.shopify.com/a.jpg' }];
  const old = { ...categoryItem('Books'), seenBrands: ['penguin'] };
  old.children.splice(1, 0, { heading: 'Brands', links: [{ title: 'Penguin', url: '/collections/books?filter.p.vendor=Penguin' }] });
  const [off] = cleanMenu(addMenuBrands([old], brands));
  assert.deepEqual(off.children.map((group) => group.heading), ['Type', 'Shop by']);
  assert.equal(addMenuBrands([off], brands), null);
  const [on] = cleanMenu(addMenuBrands([{ ...off, brands: true }], brands));
  assert.deepEqual(on.children[1].links, [{ title: 'Penguin', url: '/collections/books?filter.p.vendor=Penguin', image: 'https://cdn.shopify.com/a.jpg', autoImage: true }]);
  const mine = { ...on, children: on.children.map((group) => ({ ...group, links: group.links.map((link) => (link.image ? { ...link, image: 'https://cdn.shopify.com/mine.jpg', autoImage: undefined } : link)) })) };
  assert.equal(addMenuBrands([mine], brands), null, 'a picture the owner picked stays');
});

test('Shop all shows the newest items in stock with pictures, and sold ones come off', async () => {
  const entry = (n, more) => ({ id: `gid://shopify/Product/${n}`, title: `Item ${n}`, handle: `item-${n}`, createdAt: `2026-01-${String(n).padStart(2, '0')}`, publishedAt: 'x', status: 'ACTIVE', tracksInventory: true, totalInventory: 1, tags: [], vendor: '', productType: '', featuredMedia: { preview: { image: { url: `https://cdn.shopify.com/${n}.jpg` } } }, ...more });
  const store = fakeStore({ productTypes: [...Array.from({ length: 14 }, (_, n) => entry(n + 1)), entry(20, { totalInventory: 0 }), entry(21, { status: 'DRAFT' }), entry(22, { publishedAt: null })], menu: cleanMenu(defaultMenu(['Clothing'])) });
  await keepProductTypes(store, categories, 'stock');
  const [group, ...rest] = store.menu[0].children;
  assert.equal(rest.length, 0);
  assert.equal(group.links.length, 12);
  assert.deepEqual(group.links[0], { title: 'Item 14', url: '/products/item-14', image: 'https://cdn.shopify.com/14.jpg', autoImage: true, product: 'gid://shopify/Product/14' });
  assert.deepEqual(store.menu.slice(1).filter((item) => item.stock !== undefined), []);
  store.products[13].totalInventory = 0;
  await takeSoldOutOfMenu(store, 'stock', [14, 13]);
  assert.equal(store.menu[0].children[0].links[0].title, 'Item 13');
  const off = fillStock(store.menu.map((item, index) => (index ? item : { ...item, stock: false })), []);
  assert.equal(off[0].children[0].links[0].title, 'All items');
  assert.equal(fillStock(off, [{ id: 'gid://shopify/Product/1', title: 'A', handle: 'a' }]), null);
});
