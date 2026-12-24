import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyToSell,
  getSellerState,
  submitItem,
  withdrawItem,
} from '../app/seller-portal.server.js';
import {
  consignorDetails,
  itemDetails,
  parseConsignorDetails,
  parseItemDetails,
} from '../app/lib/recordDetails.js';
import { DEFAULT_SELLER_RULES, cleanSellerProgram, parseSellerProgram, sellerRules } from '../app/seller-program.server.js';

const fullApplication = {
  firstName: 'Ada',
  lastName: 'Lee',
  email: 'ada@example.com',
  phone: '(905) 555-0100',
  address: '1 Main St',
  city: 'Hamilton',
  province: 'ON',
  postalCode: 'l8p 1a1',
  country: 'Canada',
  payoutEmail: 'ada.pay@example.com',
  categories: ['Clothing', 'Not a real one'],
  instagram: '@ada',
  facebook: '',
  otherSites: 'ebay.ca/usr/ada\nwww.adashop.com',
  sellerType: 'private',
  shippingPolicy: 'Ships within 2 days, anywhere in Canada, with tracking.',
  returnsAccepted: 'yes',
  returnsDays: '14',
  returnsPaidBy: 'buyer',
  returnsPolicyUrl: 'www.adashop.com/returns',
  agree: true,
};

// A pretend Shopify store: just enough of the Admin API for the seller page.
function fakeStore({ program = { enabled: true, sellerShare: 75 }, consignors = [], items = [] } = {}) {
  const records = { consignor: new Map(), consignment_item: new Map() };
  let nextId = 1;
  const files = [];
  const add = (type, handle, fields) => {
    const existing = records[type].get(handle);
    const id = existing?.id || `gid://shopify/Metaobject/${nextId++}`;
    records[type].set(handle, { id, handle, fields });
    return { id, handle };
  };
  consignors.forEach((entry) => add('consignor', entry.handle, entry.fields));
  items.forEach((entry) => add('consignment_item', entry.handle, entry.fields));

  const asNode = (record) => ({
    id: record.id,
    handle: record.handle,
    fields: record.fields.map(({ key, value }) => ({
      key,
      jsonValue: value,
      reference: key === 'photo' ? { id: value, image: { url: `https://cdn.test/${value}.jpg` } } : null,
    })),
  });

  const admin = {
    graphql: async (query, { variables } = {}) => {
      let data;
      if (query.includes('query ActiveSubscriptions')) {
        data = { currentAppInstallation: { activeSubscriptions: [{ id: 'sub', name: 'Marketplace', status: 'ACTIVE' }] } };
      } else if (query.includes('query SellerPortal')) {
        data = {
          shop: {
            name: 'Test Store',
            currencyCode: 'CAD',
            sellerProgramSetting: { value: JSON.stringify(program) },
          },
          consignors: { nodes: [...records.consignor.values()].map(asNode) },
          items: { nodes: [...records.consignment_item.values()].map(asNode) },
        };
      } else if (query.includes('GetMetaobjectDefinition')) {
        data = { metaobjectDefinitionByType: { id: `def-${variables.type}`, type: variables.type, fieldDefinitions: [] } };
      } else if (query.includes('UpdateMetaobjectDefinition')) {
        data = { metaobjectDefinitionUpdate: { metaobjectDefinition: { id: variables.id }, userErrors: [] } };
      } else if (query.includes('UpsertSellerRecord')) {
        const saved = add(variables.handle.type, variables.handle.handle, variables.metaobject.fields);
        data = { metaobjectUpsert: { metaobject: saved, userErrors: [] } };
      } else if (query.includes('DeleteSellerItem')) {
        for (const [handle, record] of records.consignment_item) {
          if (record.id === variables.id) records.consignment_item.delete(handle);
        }
        data = { metaobjectDelete: { deletedId: variables.id, userErrors: [] } };
      } else if (query.includes('PrepareSellerPhoto')) {
        data = { stagedUploadsCreate: { stagedTargets: [{ url: 'https://upload.test/', resourceUrl: 'https://upload.test/file', parameters: [] }], userErrors: [] } };
      } else if (query.includes('SaveSellerPhoto')) {
        const id = `gid://shopify/MediaImage/${files.length + 1}`;
        files.push(id);
        data = { fileCreate: { files: [{ id }], userErrors: [] } };
      } else {
        throw new Error(`Unexpected query: ${query.slice(0, 60)}`);
      }
      return { json: async () => ({ data }) };
    },
  };
  return { admin, records, files };
}

function field(record, key) {
  return record.fields.find((entry) => entry.key === key)?.value;
}

const BOX = {
  category: 'Clothing', parcelType: 'medium', length: '40', width: '30', height: '20', weight: '1.2',
  brand: 'CCM', size: 'XL', description: 'Home jersey, worn to a handful of games, no pulls.',
  colours: 'Blue', ageGroup: 'Adults (18+)', itemType: 'T-shirts and tops', flaws: 'None', department: 'Men', chest: '60',
};

function photoForm(values, photoCount = 3) {
  const form = new FormData();
  Object.entries({ ...BOX, ...values }).forEach(([key, value]) => form.append(key, value));
  for (let index = 0; index < photoCount; index += 1) {
    form.append('photos', new File(['jpeg-bytes'], `p${index}.jpg`, { type: 'image/jpeg' }));
  }
  return form;
}

const approvedSeller = (customerId = '111', number = 7, policies = true) => ({
  handle: `consignor-${number}-sam-seller`,
  fields: [
    { key: 'number', value: String(number) },
    { key: 'first_name', value: 'Sam' },
    { key: 'last_name', value: 'Seller' },
    { key: 'commission_pct', value: '75' },
    { key: 'notes', value: consignorDetails({
      customerId,
      sellerStatus: 'approved',
      sellerApplication: policies ? { sellerType: 'private', shippingPolicy: 'Ships within 2 days with tracking.', returnsAccepted: 'no' } : null,
    }) },
  ],
});

test.beforeEach(() => {
  globalThis.fetch = async () => ({ ok: true, status: 204 });
});

test('seller details survive a save and keep older records readable', () => {
  const saved = parseConsignorDetails(consignorDetails({ city: 'Hamilton', customerId: '42', sellerStatus: 'pending' }));
  assert.equal(saved.customerId, '42');
  assert.equal(saved.sellerStatus, 'pending');
  assert.equal(saved.city, 'Hamilton');
  assert.equal(parseConsignorDetails(consignorDetails({ sellerStatus: 'hacker' })).sellerStatus, '');
  assert.equal(parseConsignorDetails('plain old note').notes, 'plain old note');

  const item = parseItemDetails(itemDetails({ source: 'seller', sellerPhotoIds: ['a', '', 'b'], declineReason: 'Blurry' }));
  assert.deepEqual(item.sellerPhotoIds, ['a', 'b']);
  assert.equal(item.declineReason, 'Blurry');
  assert.deepEqual(parseItemDetails('').sellerPhotoIds, []);
});

test('seller settings stay within sensible limits and are off by default', () => {
  assert.equal(parseSellerProgram(null).enabled, false);
  assert.equal(parseSellerProgram('not json').enabled, false);
  const cleaned = cleanSellerProgram({ enabled: 'true', sellerShare: 250, shipWithinDays: 0, maxWaiting: 'x' });
  assert.equal(cleaned.enabled, true);
  assert.equal(cleaned.sellerShare, 100);
  assert.equal(cleaned.shipWithinDays, 1);
  assert.equal(cleaned.maxWaiting, 20);
});

test('a signed-in customer applies and waits for approval', async () => {
  const store = fakeStore();
  assert.equal((await getSellerState(store.admin, '555')).seller, null);

  await applyToSell(store.admin, '555', fullApplication);
  const [record] = store.records.consignor.values();
  assert.equal(field(record, 'commission_pct'), '75');
  assert.equal(field(record, 'phone'), '(905) 555-0100');
  const details = parseConsignorDetails(field(record, 'notes'));
  assert.equal(details.sellerStatus, 'pending');
  assert.equal(details.city, 'Hamilton');
  assert.equal(details.postalCode, 'L8P 1A1');
  assert.equal(details.sellerApplication.payoutEmail, 'ada.pay@example.com');
  assert.deepEqual(details.sellerApplication.categories, ['Clothing']);
  assert.equal(details.sellerApplication.instagram, 'https://instagram.com/ada');
  assert.deepEqual(details.sellerApplication.otherSites, ['https://ebay.ca/usr/ada', 'https://www.adashop.com']);
  assert.ok(details.sellerApplication.agreedAt);
  assert.equal(details.sellerApplication.returnsPolicyUrl, 'https://www.adashop.com/returns');

  const state = await getSellerState(store.admin, '555');
  assert.equal(state.seller.status, 'pending');
  assert.deepEqual(state.items, []);
  await assert.rejects(applyToSell(store.admin, '555', fullApplication), /already signed up/);
});

test('applying needs sign-in, the program on, and the rules agreed', async () => {
  await assert.rejects(applyToSell(fakeStore().admin, '', {}), /Sign in/);
  await assert.rejects(
    applyToSell(fakeStore({ program: { enabled: false } }).admin, '9', fullApplication),
    /not taking new sellers/,
  );
  const missing = (changes) => applyToSell(fakeStore().admin, '9', { ...fullApplication, ...changes });
  await assert.rejects(missing({ agree: false }), /agree/);
  await assert.rejects(missing({ phone: '' }), /phone/);
  await assert.rejects(missing({ phone: '555-01' }), /phone/);
  await assert.rejects(missing({ postalCode: '' }), /full address/);
  await assert.rejects(missing({ city: '' }), /full address/);
  await assert.rejects(missing({ payoutEmail: 'nope' }), /payouts sent to/);
  await assert.rejects(missing({ categories: [] }), /at least one/);
  await assert.doesNotReject(missing({ instagram: '', facebook: '', otherSites: '' }));
  // Every seller says who they are and has both policies, written or linked.
  await assert.rejects(missing({ sellerType: '' }), /private person or a business/);
  await assert.rejects(missing({ sellerType: 'business' }), /business name/);
  await assert.rejects(missing({ shippingPolicy: '' }), /shipping policy/);
  await assert.rejects(missing({ shippingPolicy: 'soon' }), /shipping policy/);
  await assert.rejects(missing({ returnsAccepted: '' }), /whether you take returns/);
  await assert.rejects(missing({ returnsDays: '' }), /how many days/);
  await assert.rejects(missing({ returnsPaidBy: '' }), /who pays/);
  await assert.doesNotReject(missing({ returnsAccepted: 'no', returnsDays: '', returnsPaidBy: '', returnsPolicyUrl: '' }));
  await assert.rejects(missing({ returnsPolicyUrl: 'not a link' }), /doesn't look right/);
  await assert.rejects(missing({ returnsPolicyUrl: 'javascript:alert(1)' }), /doesn't look right/);
  await assert.doesNotReject(missing({ sellerType: 'business', businessName: 'Ada Shop Inc.' }));
  // What people type for profiles and other places is never rejected.
  await assert.doesNotReject(missing({ instagram: 'not a profile' }));
  await assert.doesNotReject(missing({ otherSites: 'my shop' }));
});

test('the seller rules fill in the store numbers, and blank means the standard rules', () => {
  const rules = sellerRules({ ...parseSellerProgram(null), sellerShare: 80, shipWithinDays: 2, returnDays: 10 });
  assert.match(rules, /You get 80% of the sale price/);
  assert.match(rules, /We keep 20%/);
  assert.match(rules, /within 2 days/);
  assert.match(rules, /paid 10 days after the item is delivered/);
  assert.doesNotMatch(rules, /\{/);
  assert.equal(cleanSellerProgram({ terms: DEFAULT_SELLER_RULES }).terms, '');
  assert.equal(sellerRules({ ...parseSellerProgram(null), terms: 'Own rules, {share}%.' }), 'Own rules, 75%.');
});

test('an approved seller posts an item that waits for approval', async () => {
  const store = fakeStore({ consignors: [approvedSeller()] });
  await submitItem(store.admin, '111', photoForm({ title: 'CuJo jersey', condition: 'Like new', price: '180', size: 'XL' }, 3));

  const [item] = store.records.consignment_item.values();
  assert.equal(item.handle, '7-001');
  assert.equal(field(item, 'status'), 'Submitted');
  assert.equal(field(item, 'price'), '180.00');
  assert.equal(field(item, 'commission_pct'), '75');
  const details = parseItemDetails(field(item, 'notes'));
  assert.equal(details.source, 'seller');
  assert.equal(details.sellerPhotoIds.length, 3);
  assert.equal(details.specifics.kind, 'clothing');
  assert.deepEqual(details.specifics.colours, ['Blue']);
  assert.equal(details.specifics.chest, 60);
  assert.equal(field(item, 'photo'), details.sellerPhotoIds[0]);
  assert.deepEqual(details.parcel, { type: 'medium', lengthCm: 40, widthCm: 30, heightCm: 20, weightG: 1200 });
  assert.equal(field(item, 'category'), 'Clothing');

  const state = await getSellerState(store.admin, '111');
  assert.equal(state.totals.waiting, 1);
  assert.equal(state.items[0].stage, 'waiting');
  assert.equal(state.items[0].title, 'CuJo jersey');
});

test('posting checks the seller, the photos and the details', async () => {
  const pending = approvedSeller();
  pending.fields[4] = { key: 'notes', value: consignorDetails({ customerId: '111', sellerStatus: 'pending' }) };
  await assert.rejects(
    submitItem(fakeStore({ consignors: [pending] }).admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5' })),
    /not active/,
  );
  const store = fakeStore({ consignors: [approvedSeller()] });
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5' }, 2)), /at least 3 photos/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5' }, 13)), /up to 12/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Mint??', price: '5' })), /Condition/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '0' })), /price/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', parcelType: '' })), /package type/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', brand: '' })), /Brand/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', description: 'Nice.' })), /description of at least/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', colours: '' })), /Colour/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', flaws: '' })), /Flaws/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', chest: '' })), /measurement/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', category: 'Spaceships' })), /category/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', height: '' })), /length, width and height/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', weight: '' })), /weight/);
  await assert.rejects(submitItem(store.admin, '111', photoForm({ title: 'X', condition: 'Good', price: '5', weight: '45' })), /too heavy/);
  await assert.rejects(submitItem(store.admin, '222', photoForm({ title: 'X', condition: 'Good', price: '5' })), /not active/);
  await assert.rejects(
    submitItem(store.admin, '111', photoForm({ title: '', condition: '', price: '5', brand: '', weight: '' })),
    /Still needed: Title, Brand.*Condition.*package weight/,
  );
  assert.equal(store.records.consignment_item.size, 0);
});

test('a seller only sees and removes their own items, and only while waiting or declined', async () => {
  const item = (handle, consignorId, status) => ({
    handle,
    fields: [
      { key: 'item_number', value: handle },
      { key: 'consignor', value: consignorId },
      { key: 'shopify_title', value: `Item ${handle}` },
      { key: 'price', value: '20.00' },
      { key: 'commission_pct', value: '75' },
      { key: 'status', value: status },
      { key: 'notes', value: itemDetails({ declineReason: status === 'Declined' ? 'Blurry photo' : '' }) },
    ],
  });
  const store = fakeStore({
    consignors: [approvedSeller('111', 7), approvedSeller('222', 8)],
    items: [],
  });
  const [mine, theirs] = [...store.records.consignor.values()];
  store.records.consignment_item.set('7-001', { id: 'i1', handle: '7-001', fields: item('7-001', mine.id, 'Submitted').fields });
  store.records.consignment_item.set('7-002', { id: 'i2', handle: '7-002', fields: item('7-002', mine.id, 'Declined').fields });
  store.records.consignment_item.set('7-003', {
    id: 'i3',
    handle: '7-003',
    fields: [...item('7-003', mine.id, 'Sold').fields, { key: 'sale_price', value: '40.00' }, { key: 'date_sold', value: '2026-12-01' }],
  });
  store.records.consignment_item.set('8-001', { id: 'i4', handle: '8-001', fields: item('8-001', theirs.id, 'Submitted').fields });

  const state = await getSellerState(store.admin, '111');
  assert.deepEqual(state.items.map((entry) => entry.id).sort(), ['7-001', '7-002', '7-003']);
  assert.equal(state.items.find((entry) => entry.id === '7-002').declineReason, 'Blurry photo');
  assert.equal(state.items.find((entry) => entry.id === '7-003').earnings, 30);
  assert.equal(state.totals.owed, 30);

  await assert.rejects(withdrawItem(store.admin, '111', '8-001'), /can no longer be removed/);
  await assert.rejects(withdrawItem(store.admin, '111', '7-003'), /can no longer be removed/);
  await withdrawItem(store.admin, '111', '7-002');
  assert.equal(store.records.consignment_item.has('7-002'), false);
  assert.equal(store.records.consignment_item.has('8-001'), true);
});

test('a seller from before policies were asked adds them before posting again', async () => {
  const store = fakeStore({ consignors: [approvedSeller('111', 7, false)] });
  const item = () => photoForm({ title: 'Cleats', condition: 'Good', price: '60' });
  assert.equal((await getSellerState(store.admin, '111')).seller.policiesMissing.length, 3);
  await assert.rejects(submitItem(store.admin, '111', item()), /shipping policy/);
  const { sellerCollectionValues } = await import('../app/item-metafields.server.js');
  const shown = sellerCollectionValues({ sellerApplication: { sellerType: 'business', businessName: 'A Inc.', shippingPolicy: 'Two days.', returnsPolicyUrl: 'javascript:alert(1)' } });
  assert.equal(shown.seller_type, 'Business');
  assert.equal(shown.business_name, 'A Inc.');
  assert.equal(shown.shipping_policy, 'Two days.');
  assert.equal(shown.returns_policy_url, '');
  const { returnsSummary } = await import('../app/lib/recordDetails.js');
  assert.equal(returnsSummary({ returnsAccepted: 'yes', returnsDays: 14, returnsPaidBy: 'buyer' }), 'This seller takes returns within 14 days of delivery. You pay for return shipping.');
  assert.equal(returnsSummary({}), '');
});

test('a seller can give the package in inches and pounds', async () => {
  const store = fakeStore({ consignors: [approvedSeller()] });
  await submitItem(store.admin, '111', photoForm({
    title: 'Cleats', condition: 'Good', price: '60',
    units: 'imperial', parcelType: 'custom', length: '14', width: '10', height: '5', weight: '2',
  }));
  const [item] = store.records.consignment_item.values();
  const { parcel } = parseItemDetails(field(item, 'notes'));
  assert.deepEqual(parcel, { type: 'custom', lengthCm: 35.6, widthCm: 25.4, heightCm: 12.7, weightG: 907 });
});

test('social profiles become links', async () => {
  const { toProfileLink } = await import('../app/lib/recordDetails.js');
  assert.equal(toProfileLink('instagram', '@sam.sells'), 'https://instagram.com/sam.sells');
  assert.equal(toProfileLink('instagram', 'https://www.instagram.com/sam/'), 'https://www.instagram.com/sam/');
  assert.equal(toProfileLink('facebook', 'facebook.com/sam.seller'), 'https://facebook.com/sam.seller');
  assert.equal(toProfileLink('facebook', 'sam.seller'), 'https://facebook.com/sam.seller');
  assert.equal(toProfileLink('facebook', 'Sam Seller'), '');
});

test('saved seller and item details keep every field when saved again', async () => {
  const rd = await import('../app/lib/recordDetails.js');
  const seller = {
    address: '1 Main St', city: 'Hamilton', province: 'ON', postalCode: 'L8P 1A1', country: 'Canada',
    customerId: '111', sellerStatus: 'approved', sellerAppliedAt: '2026-12-17T00:00:00Z',
    sellerApplication: {
      payoutEmail: 'pay@x.ca', categories: ['Shoes'], categoryNote: 'note', link: '',
      instagram: 'https://instagram.com/a', facebook: 'https://facebook.com/a',
      tiktok: 'https://tiktok.com/@a', youtube: 'https://youtube.com/@a', website: 'https://a.ca',
      shopName: 'A Shop', shopHandle: 'a-shop', oldShopHandles: ['seller-1'], bio: 'Hi.', photoUrl: 'https://cdn.shopify.com/a.jpg',
      otherSites: ['https://ebay.ca/a'], shipWithinDays: 14, agreedAt: '2026-12-17T00:00:00Z',
      sellerType: 'business', businessName: 'A Inc.', shippingPolicy: 'Ships in two days.', shippingPolicyUrl: '',
      returnsAccepted: 'yes', returnsDays: 30, returnsPaidBy: 'seller', returnsPolicy: '', returnsPolicyUrl: 'https://a.ca/returns',
      x: 'https://x.com/a', coverUrl: 'https://cdn.shopify.com/c.jpg', coverFocus: 'bottom', bannerTheme: 'night',
    },
  };
  const sellerAgain = rd.parseConsignorDetails(rd.consignorDetails(rd.parseConsignorDetails(rd.consignorDetails(seller))));
  for (const key of Object.keys(seller)) assert.deepEqual(sellerAgain[key], seller[key], key);

  const item = {
    source: 'seller', submittedAt: '2026-12-17T00:00:00Z', declineReason: '', shipsFrom: '',
    sellerPhotoIds: ['gid://shopify/MediaImage/1'],
    parcel: { type: 'small', lengthCm: 25, widthCm: 20, heightCm: 10, weightG: 800 },
  };
  const itemAgain = rd.parseItemDetails(rd.itemDetails(rd.parseItemDetails(rd.itemDetails(item))));
  for (const key of Object.keys(item)) assert.deepEqual(itemAgain[key], item[key], key);
});

test('package weight converts to the store weight unit, rounded up', async () => {
  const { gramsToUnit, unitToGrams } = await import('../app/lib/recordDetails.js');
  assert.equal(gramsToUnit(1200, 'KILOGRAMS'), 1.2);
  assert.equal(gramsToUnit(1200, 'GRAMS'), 1200);
  assert.equal(gramsToUnit(1200, 'POUNDS'), 2.65);
  assert.equal(gramsToUnit(1200, 'OUNCES'), 42.4);
  assert.equal(gramsToUnit(1200, 'nonsense'), 1.2);
  assert.equal(Math.round(unitToGrams(2, 'POUNDS')), 907);
});

test('a seller item gets a full Shopify listing, SEO included', async () => {
  const { sellerListing, sellerSeo } = await import('../app/lib/itemFields.js');
  const listing = sellerListing({
    description: 'Bauer skates', shopifyTitle: 'Bauer skates', productDescription: 'Worn twice.',
    brand: 'Bauer', size: '9', condition: 'Like new', category: 'Sporting Goods', price: 120, itemNumber: '7-001',
    sellerPhotos: [{ id: 'gid://shopify/MediaImage/1', url: 'https://x/1.jpg' }],
  });
  assert.equal(listing.seoTitle, 'Bauer skates');
  assert.equal(listing.seoDescription, 'Worn twice. Bauer, size 9, Like new condition.');
  assert.equal(listing.productType, 'Sporting Goods');
  // Online seller items stay out of the in-store Consignment collection.
  assert.equal(listing.tags, 'Marketplace, Ships from seller');
  assert.equal(listing.publishToPos, false);
  assert.equal(listing.media[0].id, 'gid://shopify/MediaImage/1');
  assert.equal(sellerSeo({ title: 'Leafs jersey', brand: 'CCM' }).seoTitle, 'Leafs jersey – CCM');
  assert.ok(sellerSeo({ title: 'x', description: 'word '.repeat(80) }).seoDescription.length <= 160);
});

test('the store sets the categories sellers choose from', async () => {
  const { cleanCategories } = await import('../app/seller-program.server.js');
  assert.deepEqual(cleanCategories(['Sneakers', ' sneakers ', '', 'Hockey cards']), [
    { name: 'Sneakers', kind: 'shoes' }, { name: 'Hockey cards', kind: 'cards' },
  ]);
  assert.deepEqual(cleanCategories([{ name: 'Signed sticks', kind: 'memorabilia' }]), [{ name: 'Signed sticks', kind: 'memorabilia' }]);
  assert.ok(cleanCategories([]).length > 0);
  const own = parseSellerProgram(JSON.stringify({ enabled: true, categories: ['Sneakers', 'Jerseys'] }));
  assert.deepEqual(own.categories.map((entry) => entry.name), ['Sneakers', 'Jerseys']);
});

test('signed memorabilia needs who signed it and how it was authenticated', async () => {
  const { cleanSpecifics } = await import('../app/lib/recordDetails.js');
  const answers = { colours: ['White'], ageGroup: 'All ages', itemType: 'Jerseys', flaws: 'None', sport: 'Hockey', player: 'Gilmour', signed: 'Yes', gameUsed: 'No' };
  const read = (extra) => (key) => ({ ...answers, ...extra })[key];
  assert.match(cleanSpecifics('memorabilia', read({}), 'Good').problem, /Authenticated by/);
  assert.match(cleanSpecifics('memorabilia', read({ authenticator: 'JSA' }), 'Good').problem, /Certificate/);
  assert.equal(cleanSpecifics('memorabilia', read({ authenticator: 'Not authenticated' }), 'Good').problem, '');
  assert.equal(cleanSpecifics('memorabilia', read({ signed: 'No', authenticator: 'JSA' }), 'Good').specifics.authenticator, '');
  assert.match(cleanSpecifics('memorabilia', read({ player: '', authenticator: 'Not authenticated' }), 'Good').problem, /player or the team/);
  assert.equal(cleanSpecifics('other', (key) => ({ colours: ['Red'], ageGroup: 'Teens (13-17)', itemType: 'Hats' })[key], 'New with tags').problem, '');
});

test('seller details for the product: ships-from public, the rest admin only', async () => {
  const { sellerProductValues, SELLER_PRODUCT_FIELDS } = await import('../app/seller-metafields.server.js');
  const values = sellerProductValues({
    firstName: 'Sam', lastName: 'Seller', number: 7, phone: '905', email: 's@x.ca', city: 'Hamilton', province: 'ON',
    sellerApplication: { instagram: 'https://instagram.com/sam', facebook: '', otherSites: ['https://ebay.ca/sam'] },
  });
  assert.equal(values.ships_from, 'Hamilton, ON');
  assert.equal(values.number, '#7');
  assert.equal(values.facebook, '');
  assert.equal(values.other_sites, 'https://ebay.ca/sam');
  const publicOnes = SELLER_PRODUCT_FIELDS.filter((entry) => entry.storefront === 'PUBLIC_READ').map((entry) => entry.key);
  assert.deepEqual(publicOnes, ['ships_from', 'shop_name', 'shop_url']);
  assert.equal(values.shop_url, '/collections/seller-7');
});

test('Shopify category is picked only on an exact name match', async () => {
  const { exactShopifyCategory, shopifyCategorySearches } = await import('../app/lib/recordDetails.js');
  const hits = [
    { id: '1', fullName: 'Apparel & Accessories > Clothing > Activewear > Sports Bras' },
    { id: '2', fullName: 'Arts & Entertainment > Hobbies & Creative Arts > Collectibles > Sports Collectibles' },
  ];
  assert.equal(exactShopifyCategory(hits, 'Sports memorabilia'), null);
  assert.equal(exactShopifyCategory(hits, 'Sports Collectibles').id, '2');
  assert.deepEqual(shopifyCategorySearches('Sports memorabilia', 'memorabilia'), ['Sports memorabilia', 'Sports Collectibles']);
  assert.deepEqual(shopifyCategorySearches('Shoes', 'shoes'), ['Shoes']);
  assert.deepEqual(shopifyCategorySearches('Accessories', 'other'), ['Accessories']);
});

test('seller location: saved only as a Shopify location id, used only when active', async () => {
  const { parseSellerProgram } = await import('../app/seller-program.server.js');
  const { sellerStockLocation } = await import('../app/seller-stock.server.js');
  assert.equal(parseSellerProgram(JSON.stringify({ sellerLocationId: 'gid://shopify/Location/42' })).sellerLocationId, 'gid://shopify/Location/42');
  assert.equal(parseSellerProgram(JSON.stringify({ sellerLocationId: 'Hamilton' })).sellerLocationId, '');
  assert.equal(parseSellerProgram(null).sellerLocationId, '');
  const program = { sellerLocationId: 'gid://shopify/Location/42' };
  assert.equal(sellerStockLocation(program, [{ id: 'gid://shopify/Location/42', isActive: false }]), null);
  assert.equal(sellerStockLocation(program, [{ id: 'gid://shopify/Location/42', isActive: true }]).id, 'gid://shopify/Location/42');
});

test('moving seller stock: zeroes the old store, stocks the seller location, takes the old store off', async () => {
  const { moveSellerStock } = await import('../app/seller-stock.server.js');
  const calls = [];
  const admin = {
    graphql: async (query, { variables } = {}) => {
      calls.push({ query, variables });
      const json = (data) => ({ json: async () => ({ data }) });
      if (query.includes('SellerStockLevels')) {
        return json({ product: { variants: { nodes: [{ inventoryItem: { id: 'gid://shopify/InventoryItem/1', inventoryLevels: { nodes: [
          { id: 'L-ham', location: { id: 'gid://shopify/Location/1' }, quantities: [{ name: 'available', quantity: 1 }, { name: 'committed', quantity: 0 }, { name: 'on_hand', quantity: 1 }] },
        ] } } }] } } });
      }
      if (query.includes('SellerStockActivate')) return json({ inventoryActivate: { inventoryLevel: { id: 'L-new' }, userErrors: [] } });
      if (query.includes('SellerStockSet')) return json({ inventorySetQuantities: { inventoryAdjustmentGroup: { id: 'g' }, userErrors: [] } });
      if (query.includes('SellerStockDeactivate')) return json({ inventoryDeactivate: { userErrors: [] } });
      throw new Error('unexpected');
    },
  };
  const result = await moveSellerStock(admin, 'gid://shopify/Product/9', 'gid://shopify/Location/2');
  assert.equal(result.moved, true);
  const set = calls.find((call) => call.query.includes('SellerStockSet')).variables.input.quantities;
  assert.deepEqual(set.map((entry) => [entry.locationId, entry.quantity]), [['gid://shopify/Location/2', 1], ['gid://shopify/Location/1', 0]]);
  assert.equal(calls.find((call) => call.query.includes('SellerStockDeactivate')).variables.inventoryLevelId, 'L-ham');
});

test('each seller gets their own store page, with socials only when given', async () => {
  const store = await import('../app/seller-store.server.js');
  assert.equal(store.sellerTag(7), 'seller-7');
  assert.equal(store.sellerStorePath(7), '/collections/seller-7');
  assert.equal(store.sellerStoreTitle({ number: 7, firstName: 'Jane', lastName: 'Doe' }), "Jane D.'s shop");
  const plain = store.sellerStoreDescription({ firstName: 'Jane', lastName: 'Doe', city: 'Hamilton', province: 'ON' });
  assert.match(plain, /shipping from Hamilton, ON/);
  assert.doesNotMatch(plain, /Follow/);
  // Links are their own shop page field now, not part of the page text.
  const social = store.sellerStoreDescription({ firstName: 'Jane', sellerApplication: { instagram: 'https://instagram.com/jane' } });
  assert.doesNotMatch(social, /instagram/);
  assert.doesNotMatch(store.sellerStoreDescription({ firstName: '<b>x</b>' }), /<b>/);
});

test('a missing-answers check lists every gap at once', async () => {
  const { cleanSpecifics } = await import('../app/lib/recordDetails.js');
  const result = cleanSpecifics('clothing', () => '', 'Good');
  assert.match(result.problem, /^Still needed: /);
  assert.ok(result.missing.length >= 2, result.problem);
  assert.match(result.problem, /measurement/);
});

test('a seller shop page shows their shop name, bio and every social they add', async () => {
  const store = await import('../app/seller-store.server.js');
  const { toProfileLink, cleanSellerApplication } = await import('../app/lib/recordDetails.js');
  assert.equal(toProfileLink('tiktok', '@jane.sells'), 'https://tiktok.com/@jane.sells');
  assert.equal(toProfileLink('youtube', 'janesells'), 'https://youtube.com/@janesells');
  const application = cleanSellerApplication({
    shopName: 'Jane\'s Vintage', bio: 'Vintage tees.\n\nShips fast.', tiktok: 'https://tiktok.com/@jane',
    youtube: 'https://youtube.com/@jane', website: 'https://jane.ca', photoUrl: 'https://cdn.shopify.com/x.jpg',
  });
  const seller = { number: 4, firstName: 'Jane', lastName: 'Doe', city: 'Hamilton', province: 'ON', sellerApplication: application };
  assert.equal(store.sellerStoreTitle(seller), "Jane's Vintage");
  const html = store.sellerStoreDescription(seller);
  assert.match(html, /class="jci-seller-bio"><p>Vintage tees.<\/p><p>Ships fast.<\/p>/);
  assert.match(html, /class="jci-seller-from">Items from Jane D., shipping from Hamilton, ON/);
  assert.equal(toProfileLink('x', '@jane'), 'https://x.com/jane');
  assert.equal(cleanSellerApplication({ photoUrl: 'javascript:alert(1)' }).photoUrl, '');
  const { sellerProductValues } = await import('../app/seller-metafields.server.js');
  const values = sellerProductValues(seller);
  assert.equal(values.shop_name, "Jane's Vintage");
  assert.equal(values.shop_url, '/collections/seller-4');
});

test('shop links are cleaned like Shopify handles and fall back to the seller number', async () => {
  const { cleanShopHandle, sellerStoreHandle, sellerStorePath } = await import('../app/seller-store.server.js');
  assert.equal(cleanShopHandle("Jane's Vintage Café!"), 'janes-vintage-cafe');
  assert.equal(cleanShopHandle('  --  '), '');
  assert.equal(sellerStoreHandle({ number: 3, sellerApplication: { shopHandle: 'test-shop' } }), 'test-shop');
  assert.equal(sellerStorePath({ number: 3, sellerApplication: {} }), '/collections/seller-3');
  assert.equal(sellerStorePath(3), '/collections/seller-3');
});
