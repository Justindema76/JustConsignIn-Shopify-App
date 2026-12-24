// The in-store consignor's page, at https://<store>/apps/sell/my-items.
//
// GET  (page)               the page, inside the store's theme
// GET  ?format=json         { signedIn, connected, items, payouts, ... }
// POST { invite }           connect the signed-in customer, using a private link

import { authenticate } from '../shopify.server';
import { activePlanCached } from '../billing.server';
import { dashboardPage } from '../dashboard-page.server';
import { PortalError, acceptInvite, portalState } from '../consignor-portal.server';

const NO_STORE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });

function errorResponse(error) {
  if (error instanceof PortalError) return json({ error: error.message }, error.status);
  console.error('Consignor page error', error);
  return json({ error: 'Something went wrong. Please try again.' }, 500);
}

async function notAvailable(admin, session) {
  if (!admin) return json({ error: 'This page is not available on this store.' }, 503);
  // Every plan has this.
  if (await activePlanCached(admin, session?.shop)) return null;
  return json({ error: 'This page is not available on this store.' }, 403);
}

export async function loader({ request }) {
  const { admin, liquid, session } = await authenticate.public.appProxy(request);
  const params = new URL(request.url).searchParams;
  if (params.get('format') !== 'json') return liquid(await dashboardPage(admin, session?.shop, params, 'store'), { layout: true, headers: NO_STORE });
  try {
    return (await notAvailable(admin, session))
      || json(await portalState(admin, params.get('logged_in_customer_id') || '', params.get('invite') || ''));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  try {
    const off = await notAvailable(admin, session);
    if (off) return off;
    const body = await request.json().catch(() => ({}));
    const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';
    await acceptInvite(admin, customerId, String(body.invite || ''));
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
