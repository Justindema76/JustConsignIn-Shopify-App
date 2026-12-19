// "Sell with us" page on the merchant's storefront.
//
// Shopify forwards https://<store>/apps/sell to /proxy/sell here (an app
// proxy, set up in shopify.app.toml) and signs each request. The page is
// returned as Liquid so it shows inside the store's own theme, header and
// footer. Its data and actions go through this same address.

import { authenticate } from '../shopify.server';
import {
  SellerError,
  applyToSell,
  getSellerState,
  shipItem,
  submitItem,
  updateProfile,
  withdrawItem,
} from '../seller-portal.server';
import { SELLER_PAGE_LIQUID } from '../seller-page.liquid.server';

const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(error) {
  if (error instanceof SellerError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error('Seller page error', error);
  return Response.json(
    { error: 'Something went wrong. Please try again.' },
    { status: 500, headers: NO_STORE },
  );
}

export async function loader({ request }) {
  const { admin, liquid } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);

  if (url.searchParams.get('format') !== 'json') {
    return liquid(SELLER_PAGE_LIQUID, { layout: true, headers: NO_STORE });
  }
  if (!admin) {
    return Response.json(
      { error: 'This store is not set up for sellers yet.' },
      { status: 503, headers: NO_STORE },
    );
  }
  try {
    const customerId = url.searchParams.get('logged_in_customer_id') || '';
    return Response.json(await getSellerState(admin, customerId), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin } = await authenticate.public.appProxy(request);
  if (!admin) {
    return Response.json(
      { error: 'This store is not set up for sellers yet.' },
      { status: 503, headers: NO_STORE },
    );
  }
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';

  try {
    const type = request.headers.get('content-type') || '';
    if (type.includes('multipart/form-data')) {
      const form = await request.formData();
      if (form.get('operation') === 'profile') {
        await updateProfile(admin, customerId, form);
        return Response.json({ ok: true, message: 'Profile saved. Your shop page is updated.' }, { headers: NO_STORE });
      }
      await submitItem(admin, customerId, form);
      return Response.json({ ok: true, message: 'Sent for approval.' }, { headers: NO_STORE });
    }

    const body = await request.json().catch(() => ({}));
    if (body.operation === 'apply') {
      await applyToSell(admin, customerId, body);
      return Response.json({ ok: true, message: 'Thanks! The store will review your application.' }, { headers: NO_STORE });
    }
    if (body.operation === 'ship') {
      await shipItem(admin, customerId, body);
      return Response.json({ ok: true, message: 'Marked as shipped. The buyer was emailed the tracking.' }, { headers: NO_STORE });
    }
    if (body.operation === 'withdraw') {
      await withdrawItem(admin, customerId, String(body.itemId || ''));
      return Response.json({ ok: true, message: 'Item removed.' }, { headers: NO_STORE });
    }
    return Response.json({ error: 'Unknown request.' }, { status: 400, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
