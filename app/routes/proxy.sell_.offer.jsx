// "Make an offer", at https://<store>/apps/sell/offer.
//
// GET  ?format=json   the signed-in shopper's own offers
// POST { productId, amount, note, email, name }   makes an offer
//
// The product page sends email and name from the signed-in customer.

import { authenticate } from '../shopify.server';
import { OfferError, makeOffer, myOffers } from '../offers.server';

const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(error) {
  if (error instanceof OfferError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error('Offer error', error);
  return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: NO_STORE });
}

export async function loader({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';
  try {
    if (!customerId) return Response.json({ signedIn: false, offers: [] }, { headers: NO_STORE });
    return Response.json({ signedIn: true, offers: await myOffers(admin, customerId, session?.shop) }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';
  try {
    const body = await request.json().catch(() => ({}));
    await makeOffer(admin, customerId, body, session?.shop);
    return Response.json({
      ok: true,
      message: 'Offer sent. If it is accepted, we email you a checkout link at your price. Shipping will be determined at checkout.',
    }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
