// Consignment appointments.
//
//   1. Someone books on the store's page (/apps/sell/book): who they are and
//      up to five items.
//   2. The store says yes or no to each item and sets the time (Appointments).
//   3. They get an email with the time and a private link to sign up
//      (/apps/sell/signup), already filled in from the booking.
//   4. Signing up makes them a consignor, and adds the items the store said
//      yes to as drafts under their name. Nothing goes on the store.
//
// Each booking is one of the app's own records in the store.

import { createHash, randomBytes } from 'node:crypto';
import { askShopify, everyRecord } from './all-records.server.js';
import { isEmail } from './email-address.js';
import { emailReady, sendEmail } from './email.server.js';
import { getActivePlan, itemLimit } from './billing.server.js';
import { BookingError, cleanApproval, cleanBooking, cleanBookingSettings, cleanSignUp, kindsTaken, niceClock, niceDay, parseBookingSettings, termsText } from './lib/booking.js';
import { consignorDetails, itemDetails, parseConsignorDetails } from './lib/recordDetails.js';
import { ensureMetaobjectsInstalled } from './metaobjects.server.js';
import { categoryNames, parseSellerProgram } from './seller-program.server.js';
import { layout } from './shopper-emails.server.js';
import { parseStoreButtons } from './store-buttons.server.js';
import { storeToday } from './store-day.server.js';

const TYPE = 'jci_booking';
const SETTINGS = { namespace: 'justconsignin', key: 'bookings' };
const LINK_DAYS = 30;
const MAX_WAITING_EACH = 2; // requests one email address can have waiting
const MAX_WAITING = 100; // and the whole store, so the page can't be flooded
const DAY = 24 * 60 * 60 * 1000;

const FIELDS = [
  { key: 'name', name: 'Name', type: 'single_line_text_field' },
  { key: 'email', name: 'Email', type: 'single_line_text_field' },
  { key: 'status', name: 'Status', type: 'single_line_text_field' },
  { key: 'details', name: 'Details', type: 'multi_line_text_field' },
  { key: 'link', name: 'Sign-up link', type: 'single_line_text_field' },
  { key: 'created_at', name: 'Requested', type: 'date_time' },
];

const DEFINITION = `#graphql
  query BookingDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id } }
`;
const CREATE_DEFINITION = `#graphql
  mutation CreateBookingDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) { metaobjectDefinition { id } userErrors { message code } }
  }
`;
const LIST = `#graphql
  query Bookings($after: String) { metaobjects(type: "jci_booking", first: 250, after: $after, sortKey: "updated_at", reverse: true) {
    nodes { id handle fields { key value } }
    pageInfo { hasNextPage endCursor }
  } }
`;
const PEOPLE = `#graphql
  query BookingConsignors($after: String) { metaobjects(type: "consignor", first: 250, after: $after) {
    nodes { id handle fields { key value } }
    pageInfo { hasNextPage endCursor }
  } }
`;
const ITEM_NUMBERS = `#graphql
  query BookingItemNumbers($after: String) { metaobjects(type: "consignment_item", first: 250, after: $after) {
    nodes { id handle number: field(key: "item_number") { value } status: field(key: "status") { value } sold: field(key: "date_sold") { value } }
    pageInfo { hasNextPage endCursor }
  } }
`;
const UPSERT = `#graphql
  mutation SaveBookingRecord($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) { metaobject { id handle } userErrors { message } }
  }
`;
const DELETE = `#graphql
  mutation DeleteBooking($id: ID!) { metaobjectDelete(id: $id) { deletedId userErrors { message } } }
`;
const SHOP = `#graphql
  query BookingShop {
    shop {
      id name email contactEmail myshopifyDomain
      primaryDomain { url }
      shopAddress { countryCodeV2 province }
      bookings: metafield(namespace: "justconsignin", key: "bookings") { value }
      program: metafield(namespace: "justconsignin", key: "seller_program") { value }
      buttons: metafield(namespace: "justconsignin", key: "store_buttons") { value }
    }
  }
`;
const SAVE_SETTINGS = `#graphql
  mutation SaveBookingSettings($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { message } } }
`;
const PICTURES = `#graphql
  query BookingPictures($ids: [ID!]!) { nodes(ids: $ids) { id ... on MediaImage { image { url(transform: { maxWidth: 400, maxHeight: 400 }) } } } }
`;

const hashOf = (token) => createHash('sha256').update(String(token || '')).digest('hex');
const noErrors = (result) => {
  if (result?.userErrors?.length) throw new Error(result.userErrors.map((error) => error.message).join(', '));
};

const ready = new Set();
async function ensureDefinition(admin, shop) {
  const key = shop || 'shop';
  if (ready.has(key)) return;
  const found = await askShopify(admin, DEFINITION, { type: TYPE });
  if (!found.metaobjectDefinitionByType) {
    const data = await askShopify(admin, CREATE_DEFINITION, { definition: { type: TYPE, name: 'Appointment', displayNameKey: 'name', fieldDefinitions: FIELDS } });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  }
  ready.add(key);
}

const fieldsOf = (node) => Object.fromEntries((node.fields || []).map((entry) => [entry.key, entry.value]));

function mapBooking(node) {
  const field = fieldsOf(node);
  let details = {};
  try { details = JSON.parse(field.details || '{}'); } catch { /* shown as empty */ }
  return { ...details, items: details.items || [], id: node.handle, recordId: node.id, email: field.email || '', status: field.status || 'waiting', link: field.link || '', createdAt: field.created_at || '' };
}

async function save(admin, type, handle, values) {
  const fields = Object.entries(values).filter(([, value]) => value !== undefined).map(([key, value]) => ({ key, value: String(value ?? '') }));
  const data = await askShopify(admin, UPSERT, { handle: { type, handle }, metaobject: { fields } });
  noErrors(data.metaobjectUpsert);
  return data.metaobjectUpsert.metaobject;
}

function saveBooking(admin, booking, changes = {}) {
  const { id, email, status, link, createdAt, ...details } = { ...booking, ...changes, recordId: undefined };
  return save(admin, TYPE, id, { name: `${details.firstName} ${details.lastName}`, email, status, link, created_at: createdAt, details: JSON.stringify(details) });
}

async function allBookings(admin, shop) {
  await ensureDefinition(admin, shop);
  return (await everyRecord(admin, LIST)).map(mapBooking);
}

async function oneBooking(admin, shop, id) {
  const booking = (await allBookings(admin, shop)).find((entry) => entry.id === String(id || ''));
  if (!booking) throw new BookingError('That appointment could not be found.', 404);
  return booking;
}

async function loadShop(admin) {
  const { shop } = await askShopify(admin, SHOP);
  const settings = parseBookingSettings(shop.bookings?.value);
  const categories = categoryNames(parseSellerProgram(shop.program?.value));
  return { shop, settings, categories, kinds: kindsTaken(settings, categories) };
}

const storePage = (shop, path) => `${String(shop.primaryDomain?.url || `https://${shop.myshopifyDomain}`).replace(/\/$/, '')}${path}`;

// Sends an email; false when it could not go out. Never logs the address.
async function send(shop, message, sender = sendEmail) {
  if (!isEmail(message.to)) return false;
  try {
    return await sender({ ...message, fromName: shop.name });
  } catch (error) {
    console.error('Could not send a booking email', error?.code || error?.name || 'error');
    return false;
  }
}

/* ---------- The store's booking page ---------- */

export async function bookingPage(admin) {
  const { shop, settings, kinds } = await loadShop(admin);
  return { open: settings.open, storeName: shop.name, kinds, today: storeToday() };
}

// photos: one file (or nothing) for each item, in the same order.
export async function requestBooking(admin, shopDomain, input, photos, { upload, sender } = {}) {
  // A box people can't see. Only programs fill it in.
  if (String(input.website || '').trim()) return { ok: true };
  const { shop, settings, kinds } = await loadShop(admin);
  if (!settings.open) throw new BookingError('This store is not taking appointments online right now.', 403);
  const booking = cleanBooking(input, { kinds, today: storeToday() });
  for (const photo of photos) {
    if (!photo) continue;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(photo.type)) throw new BookingError('Photos must be pictures.');
    if (photo.size > 10 * 1024 * 1024) throw new BookingError('Each photo must be smaller than 10 MB.');
  }
  const waiting = (await allBookings(admin, shopDomain)).filter((entry) => entry.status === 'waiting');
  if (waiting.filter((entry) => entry.email.toLowerCase() === booking.email.toLowerCase()).length >= MAX_WAITING_EACH) {
    throw new BookingError('We already have your request. We will email you soon.');
  }
  if (waiting.length >= MAX_WAITING) throw new BookingError('We have a lot of requests right now. Please try again in a few days.', 429);

  await Promise.all(booking.items.map(async (item, index) => {
    if (photos[index] && upload) item.photoId = await upload(admin, photos[index], `Appointment ${item.title}`);
  }));
  const id = `booking-${Date.now()}-${randomBytes(4).toString('hex')}`;
  await saveBooking(admin, { ...booking, id, status: 'waiting', link: '', createdAt: new Date().toISOString() });

  const notify = parseStoreButtons(shop.buttons?.value);
  await send(shop, {
    to: notify.emailMe ? notify.emailTo || shop.email : '',
    replyTo: booking.email,
    subject: `New appointment request from ${booking.firstName} ${booking.lastName}`,
    ...layout({
      storeName: shop.name,
      heading: `${booking.firstName} ${booking.lastName} wants to bring in ${booking.items.length} item${booking.items.length === 1 ? '' : 's'}`,
      lines: [`Wants: ${niceDay(booking.day)}, ${booking.time.toLowerCase()}`, ...booking.items.map((item) => [item.title, item.brand, item.size && `size ${item.size}`, item.condition].filter(Boolean).join(', '))],
      button: { label: 'Approve or decline', url: `https://admin.shopify.com/store/${shop.myshopifyDomain.replace('.myshopify.com', '')}/apps/justconsignin/app/appointments` },
      footer: 'To change or stop these emails, open JustConsignIn in Shopify, then Settings, Sell with us.',
    }),
  }, sender);
  return { ok: true };
}

/* ---------- The Appointments page in the app ---------- */

export async function listBookings(admin, shopDomain) {
  const [bookings, { shop, settings, categories }] = await Promise.all([allBookings(admin, shopDomain), loadShop(admin)]);
  const ids = [...new Set(bookings.flatMap((entry) => entry.items.map((item) => item.photoId)).filter(Boolean))];
  const urls = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    const data = await askShopify(admin, PICTURES, { ids: ids.slice(start, start + 100) });
    (data.nodes || []).forEach((node) => { if (node?.image?.url) urls.set(node.id, node.image.url); });
  }
  return {
    settings,
    categories,
    emails: emailReady(),
    bookUrl: storePage(shop, '/apps/sell/book'),
    today: storeToday(),
    bookings: bookings.map((entry) => ({ ...entry, link: undefined, recordId: undefined, items: entry.items.map((item) => ({ ...item, photo: urls.get(item.photoId) || '' })) })),
  };
}

export async function waitingBookings(admin, shopDomain) {
  return (await allBookings(admin, shopDomain)).filter((entry) => entry.status === 'waiting').length;
}

export async function saveBookingSettings(admin, input) {
  const { shop } = await loadShop(admin);
  const settings = cleanBookingSettings(input);
  const data = await askShopify(admin, SAVE_SETTINGS, { metafields: [{ ownerId: shop.id, ...SETTINGS, type: 'json', value: JSON.stringify(settings) }] });
  noErrors(data.metafieldsSet);
  return settings;
}

// Approves (or, for one already approved, changes the time and sends a new
// link, which turns the old one off).
export async function approveBooking(admin, shopDomain, input, { sender } = {}) {
  const booking = await oneBooking(admin, shopDomain, input.id);
  if (!['waiting', 'approved'].includes(booking.status)) throw new BookingError('This appointment was already dealt with.');
  const answer = cleanApproval(input, booking, storeToday());
  const { shop } = await loadShop(admin);
  const token = randomBytes(24).toString('base64url');
  const url = storePage(shop, `/apps/sell/signup?link=${token}`);
  const approved = {
    ...booking,
    status: 'approved',
    link: hashOf(token),
    linkUntil: new Date(Date.now() + LINK_DAYS * DAY).toISOString(),
    items: booking.items.map((item, index) => ({ ...item, accepted: answer.accepted[index] })),
    visitDay: answer.day,
    visitClock: answer.clock,
    visitNote: answer.note,
  };
  await saveBooking(admin, approved);
  const yes = approved.items.filter((item) => item.accepted).map((item) => item.title);
  const no = approved.items.filter((item) => !item.accepted).map((item) => item.title);
  const sent = await send(shop, {
    to: booking.email,
    replyTo: shop.contactEmail || shop.email,
    subject: `Your appointment at ${shop.name} is confirmed`,
    ...layout({
      storeName: shop.name,
      heading: 'Your appointment is confirmed',
      lines: [
        `Hi ${booking.firstName},`,
        `We'd like to meet you on ${niceDay(answer.day)} at ${niceClock(answer.clock)}.`,
        `Please bring: ${yes.join(', ')}.`,
        ...(no.length ? [`Please leave at home: ${no.join(', ')}.`] : []),
        "Before you come in, please finish signing up. We've filled in your details already.",
      ],
      quote: answer.note,
      quoteBy: answer.note ? shop.name : '',
      button: { label: 'Finish signing up', url },
      footer: `This link is just for you and works for ${LINK_DAYS} days. You're getting this because you asked for an appointment at ${shop.name}.`,
    }),
  }, sender);
  // The link is shown once in the app, to text or copy if the email fails.
  return { sent, url };
}

export async function declineBooking(admin, shopDomain, input, { sender } = {}) {
  const booking = await oneBooking(admin, shopDomain, input.id);
  if (booking.status !== 'waiting') throw new BookingError('This appointment was already dealt with.');
  const { shop } = await loadShop(admin);
  const note = String(input.note || '').trim().slice(0, 500);
  await saveBooking(admin, booking, { status: 'declined', link: '' });
  const sent = await send(shop, {
    to: booking.email,
    replyTo: shop.contactEmail || shop.email,
    subject: `Your request at ${shop.name}`,
    ...layout({
      storeName: shop.name,
      heading: "We can't take these items right now",
      lines: [`Hi ${booking.firstName},`, 'Thank you for asking us. We have to pass this time.'],
      quote: note,
      quoteBy: note ? shop.name : '',
      button: { label: 'Visit our store', url: storePage(shop, '/') },
      footer: `You're getting this because you asked for an appointment at ${shop.name}.`,
    }),
  }, sender);
  return { sent };
}

export async function deleteBooking(admin, shopDomain, id) {
  const booking = await oneBooking(admin, shopDomain, id);
  noErrors((await askShopify(admin, DELETE, { id: booking.recordId })).metaobjectDelete);
}

/* ---------- Signing up ---------- */

async function everyConsignor(admin) {
  return (await everyRecord(admin, PEOPLE)).map((node) => {
    const field = fieldsOf(node);
    return { id: node.id, handle: node.handle, number: Number(field.number) || 0, email: field.email || '', commissionPct: Number(field.commission_pct ?? 50), details: parseConsignorDetails(field.notes) };
  });
}

// Someone who already consigns here keeps their record and their own share.
// Online sellers are a different arrangement, so they are left out.
const samePerson = (people, booking) => people.find((entry) => entry.details.importKey === booking.id)
  || people.find((entry) => !entry.details.customerId && entry.email.trim().toLowerCase() === booking.email.trim().toLowerCase());

async function bookingFor(admin, shopDomain, token) {
  const hash = hashOf(token);
  const booking = token ? (await allBookings(admin, shopDomain)).find((entry) => entry.link && entry.link === hash) : null;
  if (!booking || !['approved', 'signed'].includes(booking.status) || Date.parse(booking.linkUntil) < Date.now()) {
    throw new BookingError('This link no longer works. Please ask the store for a new one.', 404);
  }
  return booking;
}

export async function signUpPage(admin, shopDomain, token) {
  const booking = await bookingFor(admin, shopDomain, token);
  const { shop, settings } = await loadShop(admin);
  const visit = `${niceDay(booking.visitDay)} at ${niceClock(booking.visitClock)}`;
  if (booking.status !== 'approved') return { done: true, storeName: shop.name, visit };
  const known = samePerson(await everyConsignor(admin), booking);
  const share = known ? known.commissionPct : settings.share;
  const { firstName, lastName, phone, email, address, city, province, postalCode } = booking;
  return {
    storeName: shop.name,
    visit,
    person: { firstName, lastName, phone, email, address, city, province, postalCode },
    items: booking.items.filter((item) => item.accepted).map((item) => item.title),
    share,
    terms: termsText(settings, share),
  };
}

const busy = new Map(); // one sign-up at a time for each booking
async function oneAtATime(key, work) {
  while (busy.has(key)) await busy.get(key).catch(() => null);
  const running = work();
  busy.set(key, running);
  try { return await running; } finally { busy.delete(key); }
}

export function signUp(admin, shopDomain, token, input) {
  return oneAtATime(hashOf(token), async () => {
    const booking = await bookingFor(admin, shopDomain, token);
    if (booking.status !== 'approved') return { ok: true };
    const person = cleanSignUp(input);
    const { shop, settings } = await loadShop(admin);
    const setup = await ensureMetaobjectsInstalled(admin, shopDomain);
    if (!setup.ok) throw new Error(setup.errors.map((error) => error.message).join(', '));
    const people = await everyConsignor(admin);
    const known = samePerson(people, booking);
    const share = known ? known.commissionPct : settings.share;
    const agreement = { at: new Date().toISOString(), share, terms: termsText(settings, share) };
    let saved = known;
    if (known) {
      await save(admin, 'consignor', known.handle, {
        phone: person.phone,
        notes: consignorDetails({ ...known.details, ...person, province: person.province || known.details.province, agreement }),
      });
    } else {
      const number = Math.max(0, ...people.map((entry) => entry.number)) + 1;
      saved = await save(admin, 'consignor', `consignor-${number}-${booking.id}`, {
        number,
        first_name: person.firstName,
        last_name: person.lastName,
        phone: person.phone,
        email: booking.email,
        date_joined: storeToday(),
        commission_pct: share,
        notes: consignorDetails({ ...person, province: person.province || shop.shopAddress?.province || '', country: shop.shopAddress?.countryCodeV2 || '', importKey: booking.id, agreement }),
      });
    }
    const signed = { ...booking, ...person, status: 'signed', consignorId: saved.id };
    await saveBooking(admin, signed);
    // They are signed up either way. If the items could not be added, the
    // Appointments page has a button to try again.
    try {
      await addItems(admin, signed);
    } catch (error) {
      console.error('Could not add the items from a booking', error?.message);
    }
    return { ok: true };
  });
}

// The items the store said yes to become drafts under the new consignor.
async function addItems(admin, booking) {
  const consignor = (await everyConsignor(admin)).find((entry) => entry.id === booking.consignorId);
  if (!consignor) throw new BookingError('Their consignor record is gone. Add them again under Consignors.');
  const items = [...booking.items];
  const left = items.filter((item) => item.accepted && !item.itemNumber).length;
  if (!left) return 0;
  const records = (await everyRecord(admin, ITEM_NUMBERS))
    .map((node) => ({ number: node.number?.value || node.handle, status: node.status?.value || 'Draft', sold: node.sold?.value }));
  // The Free plan holds a set number of items for sale at a time.
  const limit = itemLimit(await getActivePlan(admin));
  const forSale = records.filter((entry) => !entry.sold && !['Sold', 'Paid', 'Returned', 'Donated', 'Declined'].includes(entry.status)).length;
  if (limit && forSale + left > limit) throw new BookingError(`The Free plan holds up to ${limit} items for sale at a time, and you have ${forSale}.`, 402);
  let sequence = records.filter((entry) => entry.number.startsWith(`${consignor.number}-`))
    .reduce((max, entry) => Math.max(max, Number(entry.number.split('-').pop()) || 0), 0);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item.accepted || item.itemNumber) continue;
    sequence += 1;
    const itemNumber = `${consignor.number}-${String(sequence).padStart(3, '0')}`;
    const values = {
      item_number: itemNumber,
      consignor: consignor.id,
      date_received: booking.visitDay,
      category: item.kind,
      description: item.title,
      size: item.size,
      condition: item.condition,
      price: '0.00',
      commission_pct: consignor.commissionPct,
      status: 'Draft',
      brand: item.brand,
      photo: item.photoId,
      notes: itemDetails({ itemNumber, brand: item.brand, locationId: consignor.details.locationId }),
    };
    await save(admin, 'consignment_item', itemNumber, Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== '')));
    items[index] = { ...item, itemNumber };
    // Saved after each one, so trying again after a problem never doubles.
    await saveBooking(admin, booking, { items });
  }
  return left;
}

export async function addBookingItems(admin, shopDomain, id) {
  const first = await oneBooking(admin, shopDomain, id);
  return oneAtATime(first.link || first.id, async () => {
    const booking = await oneBooking(admin, shopDomain, id);
    if (booking.status !== 'signed') throw new BookingError('They need to finish signing up first.');
    return { added: await addItems(admin, booking) };
  });
}

// Shopify asked to erase a shopper: their bookings go, found by email.
export async function forgetBookings(admin, email) {
  const wanted = String(email || '').trim().toLowerCase();
  if (!wanted) return 0;
  if (!(await askShopify(admin, DEFINITION, { type: TYPE })).metaobjectDefinitionByType) return 0;
  const theirs = (await everyRecord(admin, LIST)).map(mapBooking).filter((entry) => entry.email.trim().toLowerCase() === wanted);
  for (const entry of theirs) noErrors((await askShopify(admin, DELETE, { id: entry.recordId })).metaobjectDelete);
  return theirs.length;
}
