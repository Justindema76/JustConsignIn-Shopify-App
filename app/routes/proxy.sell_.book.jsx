// Booking an appointment and signing up to consign, at https://<store>/apps/sell/book.
//
// GET                the page, inside the store's theme
// GET ?format=json   { open, storeName, kinds, today, share, terms }
// POST (form)        booking: the answers as JSON; photo0 to photo4

import { authenticate } from '../shopify.server';
import { BOOKING_PAGE_LIQUID } from '../booking-pages.liquid.server';
import { bookingReply } from '../booking-proxy.server';
import { bookingPage, requestBooking } from '../booking.server';
import { BookingError, MAX_BOOKING_ITEMS } from '../lib/booking.js';
import { uploadPhoto } from '../seller-portal.server';

export async function loader({ request }) {
  const proxy = await authenticate.public.appProxy(request);
  if (new URL(request.url).searchParams.get('format') !== 'json') return proxy.liquid(BOOKING_PAGE_LIQUID, { layout: true, headers: { 'Cache-Control': 'no-store' } });
  return bookingReply(request, (admin) => bookingPage(admin), proxy);
}

export async function action({ request }) {
  return bookingReply(request, async (admin, shop) => {
    const form = await request.formData();
    let input;
    try { input = JSON.parse(String(form.get('booking') || '')); } catch { input = null; }
    if (!input || typeof input !== 'object') throw new BookingError('Please fill in the form and try again.');
    const photos = Array.from({ length: MAX_BOOKING_ITEMS }, (_, index) => {
      const file = form.get(`photo${index}`);
      return file instanceof File && file.size > 0 ? file : null;
    });
    return requestBooking(admin, shop, input, photos, { upload: uploadPhoto });
  });
}

