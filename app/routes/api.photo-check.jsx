import { Buffer } from 'node:buffer';
import { authenticate } from '../shopify.server';
import { activePlanCached } from '../billing.server';
import { NO_LIMIT, photoLimit } from '../lib/photoAnswer';
import { photoReaderOn, readPhotos } from '../photo-reader.server';
import { photoChecksUsed, takePhotoCheck } from '../photo-usage.server';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTOS = 4;
const MAX_SIZE = 4 * 1024 * 1024;

// Is photo reading on for this store, and how many are left this month?
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  if (!photoReaderOn(session.shop)) return Response.json({ on: false });
  const limit = photoLimit(await activePlanCached(admin, session.shop), session.shop);
  const used = limit ? await photoChecksUsed(session.shop) : 0;
  return Response.json({ on: true, limit, left: Math.max(0, limit - used), unlimited: limit === NO_LIMIT });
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
  const limit = photoLimit(await activePlanCached(admin, session.shop), session.shop);
  if (!limit) return fail('Photo reading comes with the Growth plan.', 403);

  if (Number(request.headers.get('content-length')) > MAX_PHOTOS * MAX_SIZE + 100000) return fail('Those photos are too big.', 413);
  const body = await request.formData().catch(() => null);
  const files = (body?.getAll('photo') || []).filter((file) => file instanceof File && file.size);
  if (!files.length || files.length > MAX_PHOTOS) return fail(`Choose 1 to ${MAX_PHOTOS} photos.`, 400);
  if (files.some((file) => !TYPES.includes(file.type) || file.size > MAX_SIZE)) return fail('That photo can’t be used. Try a JPG or PNG.', 400);

  const store = await storeDetails(admin);
  const photos = await Promise.all(files.map(async (file) => ({
    type: file.type,
    data: Buffer.from(await file.arrayBuffer()).toString('base64'),
  })));

  const check = await takePhotoCheck(session.shop, limit, { shared: limit !== NO_LIMIT });
  if (!check.ok) {
    return fail(check.reason === 'store'
      ? `You’ve used all ${limit} photo checks this month. They start over on the 1st.`
      : 'Photo reading is resting until the 1st. You can still add items by hand.', 429);
  }
  try {
    const answer = await readPhotos(photos, store);
    return Response.json({ answer, left: Math.max(0, limit - await photoChecksUsed(session.shop)), limit });
  } catch (error) {
    await check.refund({ wasRead: error.wasRead !== false }).catch(() => {});
    return fail(error.message || 'Something went wrong reading the photo. Try again.', 502);
  }
}
