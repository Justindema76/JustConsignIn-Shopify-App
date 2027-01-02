// What the booking and sign-up pages share: who may use them, and replies.
import { activePlanCached } from './billing.server';
import { BookingError } from './lib/booking.js';
import { authenticate } from './shopify.server';
import { onStoreTime } from './store-day.server';

export const NO_STORE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });

// Runs work(admin, shop) for a store with a plan, on the store's own date.
export async function bookingReply(request, work, signedIn = null) {
  const { admin, session } = signedIn || await authenticate.public.appProxy(request);
  try {
    if (!admin || !(await activePlanCached(admin, session?.shop))) return json({ error: 'This page is not available on this store.' }, 403);
    return json(await onStoreTime(admin, session.shop, () => work(admin, session.shop)));
  } catch (error) {
    if (error instanceof BookingError) return json({ error: error.message }, error.status);
    console.error('Booking page error', error?.message);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
