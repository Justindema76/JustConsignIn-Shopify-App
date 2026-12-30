// Finished photo checks, kept so a store can come back to them without paying
// for the same check twice.
import db from './db.server.js';

export const MOST_SHOWN = 100;
export const MAX_DETAILS = 600;

export const cleanDetails = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_DETAILS);

// Only pictures in Shopify's own files.
export function cleanPhotos(value) {
  return (Array.isArray(value) ? value : [])
    .filter((photo) => /^gid:\/\/shopify\/MediaImage\/\d+$/.test(photo?.id) && URL.canParse(photo?.url) && new URL(photo.url).origin === 'https://cdn.shopify.com')
    .slice(0, 4)
    .map(({ id, url }) => ({ id, url }));
}

export function findCheck(shop, id, { client = db } = {}) {
  return id ? client.savedCheck.findFirst({ where: { id: String(id), shop } }) : null;
}

// Checking again replaces the old answer. Returns the id, or '' when it
// couldn't be saved: the answer is on the screen either way.
export async function saveCheck(shop, { id = '', answer, state, details }, { client = db } = {}) {
  try {
    const data = { answer, state, details };
    if (id && (await client.savedCheck.updateMany({ where: { id, shop }, data })).count) return id;
    return (await client.savedCheck.create({ data: { shop, ...data } })).id;
  } catch (error) {
    console.error('Photo check not saved', error?.message);
    return '';
  }
}

export function listChecks(shop, { client = db } = {}) {
  return client.savedCheck.findMany({
    where: { shop },
    orderBy: { updatedAt: 'desc' },
    take: MOST_SHOWN,
    select: { id: true, answer: true, state: true, details: true, photos: true, asking: true, updatedAt: true },
  });
}

// change: { photos } or { asking }.
export async function changeCheck(shop, id, change, { client = db } = {}) {
  const data = {};
  if ('photos' in change) data.photos = cleanPhotos(change.photos);
  if ('asking' in change) {
    const asking = change.asking === '' || change.asking === null ? null : Number(change.asking);
    if (asking !== null && !(asking >= 0 && asking <= 1000000)) return false;
    data.asking = asking;
  }
  if (!Object.keys(data).length) return false;
  return (await client.savedCheck.updateMany({ where: { id: String(id), shop }, data })).count === 1;
}

export async function removeCheck(shop, id, { client = db } = {}) {
  await client.savedCheck.deleteMany({ where: { id: String(id), shop } });
}
