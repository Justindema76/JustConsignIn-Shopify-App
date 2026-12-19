// The shopper's watch list, at https://<store>/apps/sell/watchlist.
//
// GET  (page)           the list, inside the store's theme
// GET  ?format=json     { signedIn, productIds, products }
// POST { productId, on } add or remove one item (the heart button)

import { authenticate } from '../shopify.server';
import { WatchlistError, getWatchedIds, setWatched, watchedProducts } from '../watchlist.server';
import { WATCHLIST_PAGE_LIQUID } from '../watchlist-page.liquid.server';
import { hasMarketplace } from '../billing.server';

const OFF = { error: 'The watch list is not available on this store.' };

const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(error) {
  if (error instanceof WatchlistError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error('Watch list error', error);
  return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: NO_STORE });
}

export async function loader({ request }) {
  const { admin, liquid, session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  if (url.searchParams.get('format') !== 'json') {
    return liquid(WATCHLIST_PAGE_LIQUID, { layout: true, headers: NO_STORE });
  }
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  if (!(await hasMarketplace(admin, session?.shop))) return Response.json(OFF, { status: 403, headers: NO_STORE });
  try {
    const customerId = url.searchParams.get('logged_in_customer_id') || '';
    if (!customerId) return Response.json({ signedIn: false, productIds: [], products: [] }, { headers: NO_STORE });
    const productIds = await getWatchedIds(admin, customerId, session?.shop);
    const products = url.searchParams.get('ids') === '1' ? [] : await watchedProducts(admin, productIds);
    return Response.json({ signedIn: true, productIds, products }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  if (!(await hasMarketplace(admin, session?.shop))) return Response.json(OFF, { status: 403, headers: NO_STORE });
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';
  try {
    const body = await request.json().catch(() => ({}));
    const productIds = await setWatched(admin, customerId, body.productId, body.on !== false, session?.shop);
    return Response.json({ ok: true, productIds }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
