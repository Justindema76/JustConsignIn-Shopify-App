// How many things are waiting on each "Needs you" page, for the Dashboard
// buttons. Loaded after the Dashboard shows, so it never slows it down.
import { onStoreTime } from '../store-day.server';
import { authenticate } from '../shopify.server';
import { pageLock } from '../plan-gate.server';
import { getSellerOrders } from '../seller-portal.server';
import { allOffers } from '../offers.server';
import { allQuestions } from '../questions.server';
import { waitingBookings } from '../booking.server';

async function count(load) {
  try {
    return await load();
  } catch (error) {
    console.warn('Dashboard count failed', error?.message);
    return 0;
  }
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  // Every plan has appointments; the rest come with Marketplace.
  const appointments = count(() => waitingBookings(admin, session.shop));
  if (await pageLock(admin, session.shop, 'sellerOrders')) return { counts: { appointments: await appointments } };
  const [sellerOrders, offers, questions] = await Promise.all([
    count(async () => (await onStoreTime(admin, session.shop, () => getSellerOrders(admin))).rows.filter((row) => row.status === 'to_ship' || row.status === 'late').length),
    count(async () => (await allOffers(admin, session.shop)).offers.filter((offer) => offer.status === 'pending').length),
    count(async () => (await allQuestions(admin, session.shop)).filter((question) => question.status !== 'answered').length),
  ]);
  return { counts: { sellerOrders, offers, questions, appointments: await appointments } };
};
