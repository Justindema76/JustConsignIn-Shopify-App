// Today's date on the store's own clock, for the dates the app saves.
//
// The server runs on UTC, so in the evening in North America its date is
// already tomorrow. Each request says which store it is for, and everything
// that runs in that request gets that store's date.

import { AsyncLocalStorage } from 'node:async_hooks';

const clock = new AsyncLocalStorage();
const known = new Map();
const KEEP_MS = 60 * 60 * 1000;

export function dateIn(timeZone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

async function zoneOf(admin, shop) {
  const saved = known.get(shop);
  if (saved && Date.now() - saved.at < KEEP_MS) return saved.zone;
  try {
    const response = await admin.graphql('#graphql\n query StoreClock { shop { ianaTimezone } }');
    const zone = (await response.json()).data?.shop?.ianaTimezone || '';
    if (zone && shop) known.set(shop, { zone, at: Date.now() });
    return zone;
  } catch (error) {
    console.warn('Could not read the store time zone', error?.message);
    return saved?.zone || '';
  }
}

// Runs the work with the store's date as "today".
export async function onStoreTime(admin, shop, work) {
  return clock.run(await zoneOf(admin, shop), work);
}

export function storeToday(now = new Date()) {
  return dateIn(clock.getStore(), now);
}
