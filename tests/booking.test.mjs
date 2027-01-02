import test from 'node:test';
import assert from 'node:assert/strict';
import { addBookingItems, approveBooking, declineBooking, forgetBookings, listBookings, requestBooking, signUp, signUpPage } from '../app/booking.server.js';
import { BookingError, cleanBooking, cleanBookingSettings, kindsTaken, niceClock, niceDay, termsText } from '../app/lib/booking.js';
import { BOOKING_PAGE_LIQUID, SIGNUP_PAGE_LIQUID } from '../app/booking-pages.liquid.server.js';
import { parseConsignorDetails } from '../app/lib/recordDetails.js';

const DAY = '2099-01-09';
const item = (title, more = {}) => ({ title, kind: 'Clothing', brand: 'Sample Brand', size: 'M', condition: 'Good', ...more });
const answers = (more = {}) => ({
  firstName: ' Sample ', lastName: 'Person', phone: '905-555-0100', email: 'sample@example.com', address: '1 Sample Street', city: 'Hamilton', postalCode: 'l8p 1a1',
  items: [item('Wool coat'), item('Denim jacket')], day: DAY, time: 'Afternoon', ...more,
});

// A pretend store that keeps what is saved.
function store({ settings = { open: true, share: 40, kinds: ['Clothing', 'Shoes'] }, people = [], failItems = false } = {}) {
  const records = { consignor: people, consignment_item: [], jci_booking: [] };
  const state = { records, failItems };
  const nodeOf = (entry) => ({ ...entry, number: entry.fields.find((f) => f.key === 'item_number'), status: entry.fields.find((f) => f.key === 'status'), sold: entry.fields.find((f) => f.key === 'date_sold') });
  state.graphql = async (query, { variables = {} } = {}) => {
    let data;
    if (query.includes('metaobjectUpsert(')) {
      const { type, handle } = variables.handle;
      if (type === 'consignment_item' && state.failItems) throw new Error('Shopify is busy');
      let entry = records[type].find((one) => one.handle === handle);
      if (!entry) records[type].push(entry = { id: `gid://shopify/Metaobject/${type}-${handle}`, handle, fields: [] });
      for (const { key, value } of variables.metaobject.fields) {
        const field = entry.fields.find((one) => one.key === key);
        if (field) field.value = value; else entry.fields.push({ key, value });
      }
      data = { metaobjectUpsert: { metaobject: { id: entry.id, handle }, userErrors: [] } };
    } else if (query.includes('metaobjectDelete(')) {
      records.jci_booking = records.jci_booking.filter((one) => one.id !== variables.id);
      data = { metaobjectDelete: { userErrors: [] } };
    } else if (query.includes('query BookingShop')) {
      data = { shop: { id: 's', name: 'Sample Store', email: 'store@example.com', myshopifyDomain: 'sample.myshopify.com', primaryDomain: { url: 'https://sample.example' }, shopAddress: { countryCodeV2: 'CA', province: 'Ontario' }, bookings: { value: JSON.stringify(settings) } } };
    } else if (query.includes('query BookingPictures')) data = { nodes: [] };
    else if (query.includes('currentAppInstallation')) data = { currentAppInstallation: { activeSubscriptions: [] } };
    else if (query.includes('metaobjects(type:')) {
      const type = query.match(/metaobjects\(type: "(\w+)"/)[1];
      data = { metaobjects: { nodes: records[type].map(nodeOf), pageInfo: { hasNextPage: false } } };
    } else if (query.includes('metaobjectDefinition')) {
      data = { metaobjectDefinitionByType: { id: 'd', fieldDefinitions: [], access: {} }, metaobjectDefinitions: { nodes: [] }, metaobjectDefinitionUpdate: { userErrors: [] }, metaobjectDefinitionCreate: { metaobjectDefinition: { id: 'd' }, userErrors: [] } };
    } else data = {};
    return { json: async () => ({ data }) };
  };
  return state;
}
const fieldsOf = (entry) => Object.fromEntries(entry.fields.map(({ key, value }) => [key, value]));
const mailbox = () => { const sent = []; return { sent, sender: async (message) => { sent.push(message); return true; } }; };
const tokenIn = (url) => new URL(url).searchParams.get('link');
const agree = { unsoldPreference: 'Donation okay', agree: true };

test('a booking needs every detail and takes five items at most', () => {
  const rules = { kinds: ['Clothing'], today: '2026-01-01' };
  const clean = cleanBooking(answers(), rules);
  assert.equal(clean.firstName, 'Sample');
  assert.equal(clean.postalCode, 'L8P 1A1');
  assert.deepEqual(clean.items[0], item('Wool coat'));
  assert.equal(cleanBooking(answers({ items: Array(5).fill(item('Hat')) }), rules).items.length, 5);
  const wrong = [{ items: Array(6).fill(item('Hat')) }, { items: [] }, { items: [item('')] }, { items: [item('Hat', { kind: 'Cars' })] }, { items: [item('Hat', { condition: '' })] },
    { phone: '555' }, { email: 'nope' }, { address: '' }, { city: '' }, { lastName: '' }, { day: '2025-12-31' }, { day: '2099-02-31' }, { time: 'Midnight' }];
  for (const change of wrong) assert.throws(() => cleanBooking(answers(change), rules), BookingError, JSON.stringify(change));
});

test('settings, terms and dates read plainly', () => {
  assert.deepEqual(cleanBookingSettings({ share: 400 }), { open: false, share: 50, kinds: [], terms: '' });
  assert.match(termsText(cleanBookingSettings({ share: 40 })), /You get 40%[^]*store keeps 60%/);
  assert.deepEqual(kindsTaken({ kinds: ['Shoes', 'Gone'] }, ['Clothing', 'Shoes']), ['Shoes']);
  assert.deepEqual(kindsTaken({ kinds: [] }, ['Clothing', 'Shoes']), ['Clothing', 'Shoes']);
  assert.equal(niceDay('2027-01-09'), 'Saturday, January 9');
  assert.deepEqual(['00:05', '12:00', '14:30'].map(niceClock), ['12:05 AM', '12:00 PM', '2:30 PM']);
});

test('from booking to consignor with drafts, filled in once', async () => {
  const admin = store();
  const mail = mailbox();
  await requestBooking(admin, 'a', answers(), [], mail);
  assert.equal(mail.sent[0].to, 'store@example.com');
  const [booking] = (await listBookings(admin, 'a')).bookings;
  assert.equal(booking.status, 'waiting');

  await assert.rejects(approveBooking(admin, 'a', { id: booking.id, accepted: [], day: DAY, clock: '14:00' }, mail), /at least one/);
  const first = await approveBooking(admin, 'a', { id: booking.id, accepted: ['0'], day: DAY, clock: '13:00' }, mail);
  const { url, sent } = await approveBooking(admin, 'a', { id: booking.id, accepted: ['0'], day: DAY, clock: '14:00', note: '<b>Ring the bell</b>' }, mail);
  assert.equal(sent, true);
  const email = mail.sent.at(-1);
  assert.equal(email.to, 'sample@example.com');
  assert.match(email.text, /2:00 PM/);
  assert.match(email.text, /Please bring: Wool coat\./);
  assert.match(email.text, /Please leave at home: Denim jacket\./);
  assert.ok(email.text.includes(url));
  assert.ok(!email.html.includes('<b>Ring'));
  // The link itself is never kept or shown in the list, and a new one turns off the old one.
  assert.ok(!JSON.stringify(admin.records).includes(tokenIn(url)));
  assert.equal(JSON.parse(JSON.stringify((await listBookings(admin, 'a')).bookings[0])).link, undefined);
  await assert.rejects(signUpPage(admin, 'a', tokenIn(first.url)), /no longer works/);
  await assert.rejects(signUpPage(admin, 'a', ''), /no longer works/);

  const page = await signUpPage(admin, 'a', tokenIn(url));
  assert.equal(page.person.address, '1 Sample Street');
  assert.equal(page.share, 40);
  assert.deepEqual(page.items, ['Wool coat']);
  await assert.rejects(signUp(admin, 'a', tokenIn(url), { ...page.person, unsoldPreference: 'Please return' }), /agree/);
  assert.equal(admin.records.consignor.length, 0);

  // Pressing the button twice makes one consignor and one set of items.
  const form = { ...page.person, ...agree, phone: '905-555-0199', email: 'someone@else.example', commissionPct: 99 };
  await Promise.all([signUp(admin, 'a', tokenIn(url), form), signUp(admin, 'a', tokenIn(url), form)]);
  assert.equal(admin.records.consignor.length, 1);
  const person = fieldsOf(admin.records.consignor[0]);
  assert.equal(person.commission_pct, '40');
  assert.equal(person.phone, '905-555-0199');
  assert.equal(person.email, 'sample@example.com');
  const details = parseConsignorDetails(person.notes);
  assert.deepEqual([details.city, details.province, details.country, details.unsoldPreference, details.agreement.share], ['Hamilton', 'Ontario', 'CA', 'Donation okay', 40]);

  assert.equal(admin.records.consignment_item.length, 1);
  const draft = fieldsOf(admin.records.consignment_item[0]);
  assert.deepEqual([draft.item_number, draft.status, draft.category, draft.description, draft.brand, draft.size, draft.condition, draft.commission_pct, draft.price, draft.consignor],
    ['1-001', 'Draft', 'Clothing', 'Wool coat', 'Sample Brand', 'M', 'Good', '40', '0.00', admin.records.consignor[0].id]);
  assert.equal((await signUpPage(admin, 'a', tokenIn(url))).done, true);
  await assert.rejects(approveBooking(admin, 'a', { id: booking.id, accepted: ['0'], day: DAY, clock: '14:00' }, mail), /already/);

  assert.equal(await forgetBookings(admin, 'SAMPLE@example.com'), 1);
  assert.equal(admin.records.jci_booking.length, 0);
});

test('someone who already consigns keeps their record and their share', async () => {
  const people = [{ id: 'c7', handle: 'consignor-7', fields: [{ key: 'number', value: '7' }, { key: 'email', value: 'Sample@Example.com' }, { key: 'commission_pct', value: '55' }, { key: 'notes', value: 'likes mornings' }] }];
  const admin = store({ people });
  await requestBooking(admin, 'a', answers(), [], mailbox());
  const [booking] = (await listBookings(admin, 'a')).bookings;
  const { url } = await approveBooking(admin, 'a', { id: booking.id, accepted: ['0', '1'], day: DAY, clock: '10:00' }, mailbox());
  const page = await signUpPage(admin, 'a', tokenIn(url));
  assert.equal(page.share, 55);
  await signUp(admin, 'a', tokenIn(url), { ...page.person, ...agree });
  assert.equal(admin.records.consignor.length, 1);
  assert.equal(parseConsignorDetails(fieldsOf(people[0]).notes).notes, 'likes mornings');
  assert.deepEqual(admin.records.consignment_item.map((entry) => [entry.handle, fieldsOf(entry).commission_pct]), [['7-001', '55'], ['7-002', '55']]);
});

test('if the items fail they are still signed up, and can be added later without doubles', async () => {
  const admin = store({ failItems: true });
  await requestBooking(admin, 'a', answers(), [], mailbox());
  const [booking] = (await listBookings(admin, 'a')).bookings;
  const { url } = await approveBooking(admin, 'a', { id: booking.id, accepted: ['0', '1'], day: DAY, clock: '10:00' }, mailbox());
  await signUp(admin, 'a', tokenIn(url), { ...(await signUpPage(admin, 'a', tokenIn(url))).person, ...agree });
  assert.deepEqual([admin.records.consignor.length, admin.records.consignment_item.length], [1, 0]);
  admin.failItems = false;
  assert.equal((await addBookingItems(admin, 'a', booking.id)).added, 2);
  assert.equal((await addBookingItems(admin, 'a', booking.id)).added, 0);
  assert.equal(admin.records.consignment_item.length, 2);
});

test('the booking page is closed, guarded and polite', async () => {
  await assert.rejects(requestBooking(store({ settings: {} }), 'a', answers(), []), /not taking/);
  const admin = store();
  await requestBooking(admin, 'a', answers({ website: 'spam' }), [], mailbox());
  assert.equal(admin.records.jci_booking.length, 0);
  await assert.rejects(requestBooking(admin, 'a', answers(), [new File(['x'], 'x.svg', { type: 'image/svg+xml' })], mailbox()), /pictures/);
  const uploads = [];
  const upload = async (_, file) => { uploads.push(file.name); return 'gid://shopify/MediaImage/1'; };
  await requestBooking(admin, 'a', answers(), [null, new File(['x'], 'b.jpg', { type: 'image/jpeg' })], { ...mailbox(), upload });
  assert.deepEqual(uploads, ['b.jpg']);
  const [booking] = (await listBookings(admin, 'a')).bookings;
  assert.deepEqual(booking.items.map((entry) => entry.photoId), [undefined, 'gid://shopify/MediaImage/1']);
  await requestBooking(admin, 'a', answers(), [], mailbox());
  await assert.rejects(requestBooking(admin, 'a', answers(), [], mailbox()), /already have your request/);
  const mail = mailbox();
  await declineBooking(admin, 'a', { id: booking.id, note: 'Full for now' }, mail);
  assert.match(mail.sent[0].text, /Full for now/);
  await assert.rejects(declineBooking(admin, 'a', { id: booking.id }, mail), /already/);
});

test('the page scripts are valid and hidden from the theme language', () => {
  for (const page of [BOOKING_PAGE_LIQUID, SIGNUP_PAGE_LIQUID]) {
    assert.ok(page.startsWith('{% raw %}') && page.endsWith('{% endraw %}'));
    const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)];
    assert.equal(scripts.length, 2);
    for (const [, code] of scripts) assert.doesNotThrow(() => new Function(code));
  }
});
