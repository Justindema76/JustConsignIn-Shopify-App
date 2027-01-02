// Signing up as a consignor, from the private link in the "Your appointment
// is confirmed" email: https://<store>/apps/sell/signup?link=...
//
// GET                the page, inside the store's theme
// GET ?format=json   their booking, already filled in
// POST (JSON)        { link, ...answers } makes them a consignor

import { authenticate } from '../shopify.server';
import { SIGNUP_PAGE_LIQUID } from '../booking-pages.liquid.server';
import { NO_STORE, bookingReply } from '../booking-proxy.server';
import { signUp, signUpPage } from '../booking.server';

export async function loader({ request }) {
  const proxy = await authenticate.public.appProxy(request);
  const params = new URL(request.url).searchParams;
  if (params.get('format') !== 'json') return proxy.liquid(SIGNUP_PAGE_LIQUID, { layout: true, headers: NO_STORE });
  return bookingReply(request, (admin, shop) => signUpPage(admin, shop, params.get('link') || ''), proxy);
}

export async function action({ request }) {
  return bookingReply(request, async (admin, shop) => {
    const body = await request.json().catch(() => ({}));
    return signUp(admin, shop, String(body?.link || ''), body || {});
  });
}
