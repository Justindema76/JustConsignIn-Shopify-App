import test from 'node:test';
import assert from 'node:assert/strict';
import { approveBooking, bookingPage, closeBooking, confirmBooking, declineBooking, forgetBookings, listBookings, requestBooking } from '../app/booking.server.js';
import { BookingError, cleanBooking, cleanBookingSettings, kindsTaken, niceClock, niceDay, termsText } from '../app/lib/booking.js';
import { BOOKING_PAGE_LIQUID } from '../app/booking-pages.liquid.server.js';
import { parseConsignorDetails } from '../app/lib/recordDetails.js';

const DAY = '2099-01-09';
const item = (title, more = {}) => ({ title, kind: 'Clothing', brand: 'Sample Brand', size: 'M', condition: 'Good', ...more });
const answers = (more = {}) => ({
  firstName: ' Sample ', lastName: 'Person', phone: '905-555-0100', email: 'sample@example.com', address: '1 Sample Street', city: 'Hamilton', postalCode: 'l8p 1a1',
  items: [item('Wool coat'), item('Denim jacket')], day: DAY, time: 'Afternoon', unsoldPreference: 'Donation okay', agree: true, ...more,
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

test('a booking needs every detail and takes five items at most', () => {
  const rules = { kinds: ['Clothing'], today: '2026-01-01' };
  const clean = cleanBooking(answers(), rules);
  assert.equal(clean.firstName, 'Sample');
  assert.equal(clean.postalCode, 'L8P 1A1');
  assert.deepEqual(clean.items[0], item('Wool coat'));
  assert.equal(cleanBooking(answers({ items: Array(5).fill(item('Hat')) }), rules).items.length, 5);
  const wrong = [{ items: Array(6).fill(item('Hat')) }, { items: [] }, { items: [item('')] }, { items: [item('Hat', { kind: 'Cars' })] }, { items: [item('Hat', { condition: '' })] },
    { phone: '555' }, { email: 'nope' }, { address: '' }, { city: '' }, { lastName: '' }, { day: '2025-12-31' }, { day: '2099-02-31' }, { time: 'Midnight' }, { agree: 'yes' }, { unsoldPreference: '' }];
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

const booked = async (admin, more) => {
  await requestBooking(admin, 'a', answers(more), [], mailbox());
  const [booking] = (await listBookings(admin, 'a')).bookings;
  await confirmBooking(admin, 'a', { id: booking.id, day: DAY, clock: '14:00' }, mailbox());
  return booking.id;
};

test('one form, a time by email, then approved in person', async () => {
  const admin = store();
  const mail = mailbox();
  const page = await bookingPage(admin);
  assert.equal(page.share, 40);
  assert.match(page.terms, /You get 40%/);
  await requestBooking(admin, 'a', answers({ commissionPct: 99 }), [], mail);
  assert.equal(mail.sent[0].to, 'store@example.com');
  const [{ id, status }] = (await listBookings(admin, 'a')).bookings;
  assert.equal(status, 'waiting');
  await assert.rejects(approveBooking(admin, 'a', { id, accepted: ['0'] }), /time/);
  await assert.rejects(confirmBooking(admin, 'a', { id, day: '2020-01-01', clock: '14:00' }, mail), /passed/);
  await assert.rejects(confirmBooking(admin, 'a', { id, day: DAY, clock: '' }, mail), /time/);

  await confirmBooking(admin, 'a', { id, day: DAY, clock: '14:00', note: '<b>Ring the bell</b>' }, mail);
  const email = mail.sent.at(-1);
  assert.equal(email.to, 'sample@example.com');
  assert.match(email.text, /January 9 at 2:00 PM/);
  assert.match(email.text, /Please bring: Wool coat, Denim jacket\./);
  assert.ok(!email.html.includes('<b>Ring'));
  await confirmBooking(admin, 'a', { id, day: DAY, clock: '15:30' }, mail);
  assert.match(mail.sent.at(-1).subject, /new time/);
  assert.equal(admin.records.consignor.length + admin.records.consignment_item.length, 0);

  // Pressing the button twice makes one consignor and one set of items.
  await assert.rejects(approveBooking(admin, 'a', { id, accepted: [] }), /at least one/);
  await Promise.all([approveBooking(admin, 'a', { id, accepted: ['0'] }), approveBooking(admin, 'a', { id, accepted: ['0'] })]);
  assert.equal(admin.records.consignor.length, 1);
  const person = fieldsOf(admin.records.consignor[0]);
  assert.deepEqual([person.first_name, person.phone, person.email, person.commission_pct], ['Sample', '905-555-0100', 'sample@example.com', '40']);
  const details = parseConsignorDetails(person.notes);
  assert.deepEqual([details.address, details.city, details.province, details.country, details.unsoldPreference, details.agreement.share], ['1 Sample Street', 'Hamilton', 'Ontario', 'CA', 'Donation okay', 40]);

  assert.equal(admin.records.consignment_item.length, 1);
  const draft = fieldsOf(admin.records.consignment_item[0]);
  assert.deepEqual([draft.item_number, draft.status, draft.category, draft.description, draft.brand, draft.size, draft.condition, draft.commission_pct, draft.price, draft.consignor],
    ['1-001', 'Draft', 'Clothing', 'Wool coat', 'Sample Brand', 'M', 'Good', '40', '0.00', admin.records.consignor[0].id]);
  await assert.rejects(confirmBooking(admin, 'a', { id, day: DAY, clock: '14:00' }, mail), /already/);

  assert.equal(await forgetBookings(admin, 'SAMPLE@example.com'), 1);
  assert.equal(admin.records.jci_booking.length, 0);
});

test('someone who already consigns keeps their record and their share', async () => {
  const people = [{ id: 'c7', handle: 'consignor-7', fields: [{ key: 'number', value: '7' }, { key: 'email', value: 'Sample@Example.com' }, { key: 'commission_pct', value: '55' }, { key: 'notes', value: 'likes mornings' }] }];
  const admin = store({ people });
  await approveBooking(admin, 'a', { id: await booked(admin), accepted: ['0', '1'] });
  assert.equal(admin.records.consignor.length, 1);
  assert.equal(parseConsignorDetails(fieldsOf(people[0]).notes).notes, 'likes mornings');
  assert.deepEqual(admin.records.consignment_item.map((entry) => [entry.handle, fieldsOf(entry).commission_pct]), [['7-001', '55'], ['7-002', '55']]);
});

test('if the items fail, trying again adds them without doubles', async () => {
  const admin = store({ failItems: true });
  const id = await booked(admin);
  assert.match((await approveBooking(admin, 'a', { id, accepted: ['0', '1'] })).problem, /couldn't be added/);
  assert.deepEqual([admin.records.consignor.length, admin.records.consignment_item.length], [1, 0]);
  admin.failItems = false;
  assert.equal((await approveBooking(admin, 'a', { id })).added, 2);
  assert.equal((await approveBooking(admin, 'a', { id })).added, 0);
  assert.deepEqual([admin.records.consignor.length, admin.records.consignment_item.length], [1, 2]);
});

test('taking nothing adds nobody', async () => {
  const admin = store();
  const id = await booked(admin);
  await closeBooking(admin, 'a', { id });
  assert.equal(admin.records.consignor.length, 0);
  await assert.rejects(approveBooking(admin, 'a', { id, accepted: ['0'] }), BookingError);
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
  for (const page of [BOOKING_PAGE_LIQUID]) {
    assert.ok(page.startsWith('{% raw %}') && page.endsWith('{% endraw %}'));
    const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)];
    assert.equal(scripts.length, 2);
    for (const [, code] of scripts) assert.doesNotThrow(() => new Function(code));
  }
});
