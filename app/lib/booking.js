// Booking a consignment appointment: what people fill in, and the rules for
// it. Shared by the store's booking page (server side) and the app's
// Appointments page, and kept free of Shopify so it can be tested.

import { isEmail } from '../email-address.js';
import { CONDITIONS } from './itemFields.js';

export const MAX_BOOKING_ITEMS = 5;
export const TIMES = ['Morning', 'Afternoon', 'Evening'];
export const UNSOLD = ['Please return', 'Donation okay', 'Ask me first'];

export const BOOKING_DEFAULTS = {
  open: false, // off until the store turns it on
  share: 50, // % of the sale price the consignor gets
  kinds: [], // the store's categories it takes; empty: all of them
  terms: '', // blank: the standard terms below
};

// {share} and {storeKeeps} are filled in from the settings.
export const DEFAULT_TERMS = `1. Your items. You own what you bring in and have the right to sell it. No fakes or stolen goods.

2. Your share. You get {share}% of the price each item sells for. The store keeps {storeKeeps}%.

3. Prices. The store looks at each item with you and sets the price. We can say no to an item.

4. Still yours. An item belongs to you until it sells.

5. Unsold items. If something doesn't sell, we do what you chose when you signed up.`;

const line = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export class BookingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function cleanBookingSettings(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const share = Math.round(Number(source.share));
  return {
    open: source.open === true,
    share: Number.isFinite(share) && share >= 1 && share <= 100 ? share : BOOKING_DEFAULTS.share,
    kinds: [...new Set((Array.isArray(source.kinds) ? source.kinds : []).map((kind) => line(kind, 60)).filter(Boolean))].slice(0, 50),
    terms: String(source.terms || '').trim() === DEFAULT_TERMS ? '' : String(source.terms || '').trim().slice(0, 8000),
  };
}

export function parseBookingSettings(value) {
  try {
    return cleanBookingSettings(typeof value === 'string' ? JSON.parse(value) : value || {});
  } catch {
    return { ...BOOKING_DEFAULTS };
  }
}

export function termsText(settings, share = settings.share) {
  const words = { share, storeKeeps: 100 - share };
  return (settings.terms || DEFAULT_TERMS).replace(/\{(share|storeKeeps)\}/g, (all, key) => String(words[key]));
}

// The kinds a person can choose from: what the store takes, in its own order.
export function kindsTaken(settings, categories) {
  const taken = categories.filter((name) => settings.kinds.includes(name));
  return taken.length ? taken : categories;
}

function cleanPerson(input) {
  const person = {
    firstName: line(input.firstName, 80),
    lastName: line(input.lastName, 80),
    phone: line(input.phone, 40),
    address: line(input.address, 200),
    city: line(input.city, 100),
    province: line(input.province, 100),
    postalCode: line(input.postalCode, 20).toUpperCase(),
  };
  if (!person.firstName || !person.lastName) throw new BookingError('Enter your first and last name.');
  if (person.phone.replace(/\D/g, '').length < 10) throw new BookingError('Enter your phone number, with area code.');
  if (!person.address || !person.city || !person.postalCode) throw new BookingError('Enter your address, city and postal code.');
  return person;
}

const realDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

// What someone sent from the booking page, checked. Throws a plain message.
export function cleanBooking(input, { kinds, today }) {
  const person = cleanPerson(input);
  const email = line(input.email, 200);
  if (!isEmail(email)) throw new BookingError('Enter a valid email address.');
  const rows = Array.isArray(input.items) ? input.items : [];
  if (!rows.length) throw new BookingError("Add at least one item you're bringing.");
  if (rows.length > MAX_BOOKING_ITEMS) throw new BookingError(`You can bring up to ${MAX_BOOKING_ITEMS} items to one appointment.`);
  const items = rows.map((row, index) => {
    const item = {
      title: line(row?.title, 120),
      kind: kinds.includes(row?.kind) ? row.kind : '',
      brand: line(row?.brand, 80),
      size: line(row?.size, 40),
      condition: CONDITIONS.includes(row?.condition) ? row.condition : '',
    };
    const missing = [!item.title && 'what it is', !item.kind && 'the kind', !item.condition && 'the condition'].filter(Boolean);
    if (missing.length) throw new BookingError(`Item ${index + 1} still needs ${missing.join(' and ')}.`);
    return item;
  });
  const day = line(input.day, 10);
  if (!realDay(day)) throw new BookingError('Choose the day you want to come in.');
  if (day < today) throw new BookingError('Choose a day that has not passed.');
  const time = TIMES.includes(input.time) ? input.time : '';
  if (!time) throw new BookingError('Choose the best time of day.');
  return { ...person, email, items, day, time };
}

// What the store decided: a yes or no for each item, and when to come in.
export function cleanApproval(input, booking, today) {
  const accepted = booking.items.map((item, index) => (input.accepted || []).map(Number).includes(index));
  if (!accepted.some(Boolean)) throw new BookingError('Say yes to at least one item, or say no thanks to the whole request.');
  const day = line(input.day, 10);
  const clock = line(input.clock, 5);
  if (!realDay(day)) throw new BookingError('Choose the day of the appointment.');
  if (day < today) throw new BookingError('Choose a day that has not passed.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) throw new BookingError('Choose the time of the appointment.');
  return { accepted, day, clock, note: String(input.note || '').trim().slice(0, 500) };
}

// The sign-up form. The email can't be changed there: the private link was
// sent to it, so it is the one thing known to be theirs.
export function cleanSignUp(input) {
  const person = cleanPerson(input);
  const unsoldPreference = UNSOLD.includes(input.unsoldPreference) ? input.unsoldPreference : '';
  if (!unsoldPreference) throw new BookingError("Choose what happens if something doesn't sell.");
  if (input.agree !== true) throw new BookingError('Please read and agree to the consignment terms.');
  return { ...person, unsoldPreference };
}

export function niceDay(day) {
  return new Intl.DateTimeFormat('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
}

export function niceClock(clock) {
  const [hours, minutes] = clock.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}
