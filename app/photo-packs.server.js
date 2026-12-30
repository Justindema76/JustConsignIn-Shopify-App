// Extra photo credits, bought through Shopify.
//
// Plans live on Shopify's own pricing page, which has no one-time purchases,
// so the Growth and Marketplace plans carry a usage meter named METER, at $1
// a unit. A pack reports what it costs (22 for 25 credits, see PACKS), not how
// many credits are in it, and Shopify adds that to the store's next bill.
import process from 'node:process';
import { activePlanCached, onTestPlan } from './billing.server.js';
import db from './db.server.js';
import { HALVES } from './photo-usage.server.js';
import { OWNER_STORES, PACKS, PACK_SIZES, photoLimit } from './lib/photoAnswer.js';

const METER = 'extra_photo_check';
const MOST_A_MONTH = 500;
const DAY = 24 * 60 * 60 * 1000;
const AGENT = 'JustConsignIn';

// Off until the server has the two Partner values that let it read a store's
// plan: whether the meter is on it, what it costs, and if a trial is running.
export const packsOn = () => Boolean(process.env.SHOPIFY_PARTNER_ID && process.env.SHOPIFY_PARTNER_TOKEN);

// Free credits a month for this store.
export async function storeLimit(admin, shop) {
  const testing = OWNER_STORES.includes(shop) && await onTestPlan(admin);
  return photoLimit(await activePlanCached(admin, shop), shop, testing);
}

async function post(url, headers, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': AGENT, ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
}

const PLAN_QUERY = `query PhotoPackPlan($appId: ID!, $shopId: ID!) {
  activeSubscription(appId: $appId, shopId: $shopId) {
    trialEndsAt
    cancelAtEndOfCycle
    items { handle price { __typename active currency ... on TieredPrice { tiers { upTo amountPerUnit amount } } } }
  }
}`;

// The price of one unit in dollars, or null when the plan has no meter with
// a single plain price.
export function meterPrice(items) {
  const meters = (items || []).filter((item) => item.price?.__typename === 'TieredPrice' && item.price.active !== false);
  if (meters.length !== 1) return null;
  const { currency, tiers } = meters[0].price;
  if (currency !== 'USD' || tiers?.length !== 1 || Number(tiers[0].amount || 0) > 0) return null;
  const each = Number(tiers[0].amountPerUnit);
  return tiers[0].amountPerUnit !== null && Number.isFinite(each) && each >= 0 ? each : null;
}

// { state: 'ready', each } or why not: 'plan' (needs to pick the plan again so
// the meter is on it) or 'trial' (Shopify doesn't bill extras in a trial).
export async function packStatus(admin) {
  const answer = await (await admin.graphql(`#graphql
    query PhotoPackStore { shop { id plan { partnerDevelopment } } currentAppInstallation { app { id } } }`)).json();
  const { shop, currentAppInstallation } = answer.data;
  const response = await post(
    `https://partners.shopify.com/${process.env.SHOPIFY_PARTNER_ID}/api/2026-07/graphql.json`,
    { 'x-shopify-access-token': process.env.SHOPIFY_PARTNER_TOKEN },
    { query: PLAN_QUERY, variables: { appId: currentAppInstallation.app.id, shopId: shop.id } },
  );
  const { data, errors } = await response.json().catch(() => ({}));
  if (!response.ok || errors?.length || !data) throw new Error(`Shopify plan lookup failed: ${response.status} ${errors?.[0]?.message || ''}`);
  const plan = data.activeSubscription;
  const each = meterPrice(plan?.items);
  if (each === null) return { state: 'plan', shopId: shop.id };
  if (plan.trialEndsAt) return { state: 'trial', until: plan.trialEndsAt, shopId: shop.id };
  // Development stores always show $0. On a real store that's a setup mistake.
  const testStore = shop.plan?.partnerDevelopment === true;
  if (each === 0 && !testStore) throw new Error('The photo credit meter has no price');
  return { state: 'ready', each, testStore, shopId: shop.id };
}

let token = null;
async function eventToken() {
  if (token && token.until > Date.now()) return token.value;
  const response = await post('https://api.shopify.com/auth/access_token', {}, {
    client_id: process.env.SHOPIFY_API_KEY,
    client_secret: process.env.SHOPIFY_API_SECRET,
    grant_type: 'client_credentials',
  });
  const { access_token: value } = await response.json().catch(() => ({}));
  if (!response.ok || !value) throw new Error(`No Shopify events token: ${response.status}`);
  token = { value, until: Date.now() + 50 * 60 * 1000 };
  return value;
}

// 'done', 'failed' (Shopify said no) or 'sending' (no clear answer yet). The
// pack's id goes along, and Shopify never bills the same id twice.
async function report(pack) {
  try {
    const response = await post('https://api.shopify.com/app/2026-10/events', { authorization: `Bearer ${await eventToken()}` }, {
      shop_id: pack.shopId,
      event_handle: METER,
      timestamp: pack.createdAt.toISOString(),
      idempotency_key: pack.id,
      attributes: { value: PACKS[pack.checks] },
    });
    if (response.ok) return 'done';
    console.error('Photo pack not accepted', response.status, (await response.text().catch(() => '')).slice(0, 300));
    if (response.status === 401) token = null;
    return [401, 408, 409, 429].includes(response.status) || response.status >= 500 ? 'sending' : 'failed';
  } catch (error) {
    console.error('Photo pack got no answer', error?.message);
    return 'sending';
  }
}

// Only the call that moves the pack on from 'sending' adds the credits.
async function finish(client, pack, status) {
  if (status === 'sending') return;
  await client.$transaction(async (tx) => {
    const { count } = await tx.photoPack.updateMany({ where: { id: pack.id, status: 'sending' }, data: { status } });
    if (count !== 1 || status !== 'done') return;
    await tx.photoCredit.upsert({ where: { shop: pack.shop }, create: { shop: pack.shop, left: pack.checks * HALVES }, update: { left: { increment: pack.checks * HALVES } } });
  });
}

// Asks Shopify again about packs it never clearly answered.
export async function settlePacks(shop, { client = db } = {}) {
  try {
    const packs = await client.photoPack.findMany({ where: { shop, status: 'sending' }, orderBy: { createdAt: 'asc' }, take: 3 });
    await Promise.all(packs.map(async (pack) => finish(client, pack, await report(pack))));
  } catch (error) {
    console.error('Photo packs not settled', error?.message);
  }
}

// Returns 'done', 'failed', 'sending' or 'limit'.
export async function buyPack({ id, shop, shopId, credits: checks }, { client = db } = {}) {
  if (!PACK_SIZES.includes(checks)) throw new Error('Unknown pack size');
  let pack = await client.photoPack.findUnique({ where: { id } });
  if (!pack) {
    const bought = await client.photoPack.aggregate({
      where: { shop, status: { not: 'failed' }, createdAt: { gt: new Date(Date.now() - 30 * DAY) } },
      _sum: { checks: true },
    });
    if ((bought._sum.checks || 0) + checks > MOST_A_MONTH) return 'limit';
    await client.photoPack.createMany({ data: [{ id, shop, shopId, checks }], skipDuplicates: true });
    pack = await client.photoPack.findUnique({ where: { id } });
  }
  if (pack.shop !== shop) return 'failed';
  if (pack.status !== 'sending') return pack.status;
  const status = await report(pack);
  await finish(client, pack, status);
  return status;
}
