import process from 'node:process';
import { authenticate } from '../shopify.server';
import { activePlanCached } from '../billing.server';
import { NO_LIMIT, PACK_SIZES, photoLimit } from '../lib/photoAnswer';
import { photoReaderOn } from '../photo-reader.server';
import { buyPack, packStatus, packsOn } from '../photo-packs.server';
import { photoCreditsLeft } from '../photo-usage.server';

const fail = (error, status) => Response.json({ error }, { status });
const NO_ANSWER = 'Shopify isn’t answering right now. Nothing was charged. Try again in a minute.';

async function store(request) {
  const { admin, session } = await authenticate.admin(request);
  if (!photoReaderOn(session.shop) || !packsOn()) return { stop: fail('Buying more isn’t on yet.', 503) };
  const limit = photoLimit(await activePlanCached(admin, session.shop), session.shop);
  if (!limit) return { stop: fail('Photo reading comes with the Growth plan.', 403) };
  if (limit === NO_LIMIT) return { stop: fail('Your store has no limit, so there’s nothing to buy.', 400) };
  try {
    return { shop: session.shop, plan: await packStatus(admin) };
  } catch (error) {
    console.error('Photo packs', error?.message);
    return { stop: fail(NO_ANSWER, 502) };
  }
}

// What more checks cost this store, or what it has to do first.
export async function loader({ request }) {
  const { stop, shop, plan } = await store(request);
  if (stop) return stop;
  const name = shop.replace('.myshopify.com', '');
  return Response.json({
    state: plan.state,
    until: plan.until,
    testStore: plan.testStore,
    packs: plan.state === 'ready' ? PACK_SIZES.map((checks) => ({ checks, price: Math.round(checks * plan.each * 100) / 100 })) : [],
    planUrl: plan.state === 'plan' ? `https://admin.shopify.com/store/${name}/charges/${process.env.SHOPIFY_APP_HANDLE || 'justconsignin'}/pricing_plans` : undefined,
  });
}

export async function action({ request }) {
  if (request.method !== 'POST') return fail('Unsupported operation', 405);
  const body = await request.clone().formData().catch(() => null);
  const id = String(body?.get('id') || '');
  const checks = Number(body?.get('checks'));
  const { stop, shop, plan } = await store(request);
  if (stop) return stop;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !PACK_SIZES.includes(checks)) return fail('Choose how many to buy.', 400);
  if (plan.state !== 'ready') return fail('Your plan can’t buy more checks yet.', 409);
  const status = await buyPack({ id, shop, shopId: plan.shopId, checks });
  if (status === 'limit') return fail('That’s more than 500 extra checks in 30 days. Email us and we’ll sort it out.', 400);
  if (status === 'failed') return fail('Shopify didn’t accept that, so nothing was charged. Try again later.', 502);
  return Response.json({ status, extra: await photoCreditsLeft(shop) });
}
