import { Buffer } from 'node:buffer';
import { authenticate } from '../shopify.server';
import { NO_LIMIT, OWNER_STORES, creditsFor, creditsUsed } from '../lib/photoAnswer';
import { startBill } from '../photo-costs.server';
import { ratesFor } from '../exchange-rates.server';
import { googleMatch } from '../google-photo-match.server';
import { READERS, STATES, photoReaderOn, readPhotos } from '../photo-reader.server';
import { packsOn, settlePacks, storeLimit } from '../photo-packs.server';
import { cleanDetails, findCheck, saveCheck } from '../saved-checks.server';
import { photoFreeUsed, photoCreditsLeft, takePhotoCheck } from '../photo-usage.server';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTOS = 4;
const MAX_SIZE = 4 * 1024 * 1024;

// Is photo reading on for this store, and how many are left this month?
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  if (!photoReaderOn(session.shop)) return Response.json({ on: false });
  const limit = await storeLimit(admin, session.shop);
  if (!limit) return Response.json({ on: true, limit, left: 0, extra: 0 });
  const unlimited = limit === NO_LIMIT;
  const canBuy = !unlimited && packsOn();
  if (canBuy) await settlePacks(session.shop);
  return Response.json({ on: true, limit, ...(await checksLeft(session.shop, limit)), unlimited, canBuy, owner: OWNER_STORES.includes(session.shop) });
}

async function checksLeft(shop, limit) {
  const [used, extra] = await Promise.all([photoFreeUsed(shop), photoCreditsLeft(shop)]);
  return { left: Math.max(0, limit - used), extra };
}

async function storeDetails(admin) {
  try {
    const response = await admin.graphql(`#graphql
      query PhotoCheckStore { shop { currencyCode shopAddress { countryCodeV2 } } }`);
    const { data } = await response.json();
    return { currency: data.shop.currencyCode, country: data.shop.shopAddress?.countryCodeV2 || '' };
  } catch {
    return {};
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const fail = (error, status) => Response.json({ error }, { status });
  if (request.method !== 'POST') return fail('Unsupported operation', 405);
  if (!photoReaderOn(session.shop)) return fail('Photo reading isn’t on yet.', 503);
  const limit = await storeLimit(admin, session.shop);
  if (!limit) return fail('Photo reading comes with the Growth plan.', 403);

  if (Number(request.headers.get('content-length')) > MAX_PHOTOS * MAX_SIZE + 100000) return fail('Those photos are too big.', 413);
  const body = await request.formData().catch(() => null);
  const files = (body?.getAll('photo') || []).filter((file) => file instanceof File && file.size);
  if (!files.length || files.length > MAX_PHOTOS) return fail(`Choose 1 to ${MAX_PHOTOS} photos.`, 400);
  if (files.some((file) => !TYPES.includes(file.type) || file.size > MAX_SIZE)) return fail('That photo can’t be used. Try a JPG or PNG.', 400);

  const said = String(body.get('state') || '');
  const state = Object.hasOwn(STATES, said) ? said : 'used';
  const asked = String(body.get('reader') || '');
  const reader = OWNER_STORES.includes(session.shop) && Object.hasOwn(READERS, asked) ? asked : 'best';
  const details = cleanDetails(body.get('details'));
  const before = await Promise.resolve(findCheck(session.shop, body.get('saved'))).catch(() => null);
  const store = await storeDetails(admin);
  const rates = await ratesFor(store.currency || 'USD');
  const photos = await Promise.all(files.map(async (file) => ({
    type: file.type,
    data: Buffer.from(await file.arrayBuffer()).toString('base64'),
  })));

  const check = await takePhotoCheck(session.shop, limit, { shared: limit !== NO_LIMIT, cost: creditsFor(state) });
  if (!check.ok) {
    return fail(check.reason === 'store'
      ? `You don’t have enough credits left for this. Your ${limit} free ones start over on the 1st.`
      : 'Photo reading is resting until the 1st. You can still add items by hand.', 429);
  }
  const bill = startBill({ shop: session.shop, photos: photos.length, model: READERS[reader] });
  try {
    const google = await googleMatch(photos[0]);
    const answer = await readPhotos(photos, { ...store, rates, google, state, reader, details, before: before?.answer }, { onReply: bill.add });
    const over = creditsFor(state) - creditsUsed(state, answer);
    if (over) await check.refund({ wasRead: true, amount: over }).catch((error) => console.error('Credit not given back', error?.message));
    // The owner's tries of cheaper models are only for comparing.
    const savedId = answer.isItem && reader === 'best' ? await saveCheck(session.shop, { id: before?.id, answer, state, details }) : '';
    const cost = OWNER_STORES.includes(session.shop) ? bill.total() : undefined;
    return Response.json({ answer, savedId, cost, limit, ...(await checksLeft(session.shop, limit)) });
  } catch (error) {
    await check.refund({ wasRead: error.wasRead !== false }).catch(() => {});
    return fail(error.message || 'Something went wrong reading the photo. Try again.', 502);
  } finally {
    await bill.save();
  }
}
