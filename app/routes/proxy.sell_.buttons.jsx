// What one product page shows, at https://<store>/apps/sell/buttons.
//
// GET ?productId=123   { signedIn, offer, ask, askLabel, watch, watching, soldBy, questions }
//
// The app's product page block asks this, so the buttons work the same in
// any theme.

import { authenticate } from '../shopify.server';
import { productButtons } from '../product-buttons.server';

const NO_STORE = { 'Cache-Control': 'no-store' };
const NONE = { offer: false, ask: false, watch: false };

export async function loader({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json(NONE, { status: 503, headers: NO_STORE });
  const url = new URL(request.url);
  try {
    return Response.json(await productButtons(admin, {
      productId: url.searchParams.get('productId'),
      customerId: url.searchParams.get('logged_in_customer_id') || '',
      shop: session?.shop,
    }), { headers: NO_STORE });
  } catch (error) {
    console.error('Product buttons error', error);
    return Response.json(NONE, { status: 500, headers: NO_STORE });
  }
}
