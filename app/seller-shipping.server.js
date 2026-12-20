// What buyers pay to ship seller items, worked out at checkout.
//
// Each seller ships their own items from their own address, so a cart with
// items from two sellers is two packages. The app tells Shopify one price:
// for each seller, the store's price for the biggest box in their part of
// the cart plus a small amount for each extra item (they go in one box),
// then the sellers added together. The store sets the prices, with its
// markup built in, in Settings. The store buys the actual labels at its
// Shopify Shipping rates and keeps the difference.
//
// How it is wired: a carrier service (the app's checkout price) and a
// shipping profile "Seller items" that ships from the seller location and
// uses it. Seller products are put in that profile; the store's own items
// keep the store's normal shipping. Needs the write_shipping scope, and a
// store on a plan that allows app shipping prices.

import crypto from 'node:crypto';
import { PARCEL_TYPES, parseItemDetails } from './lib/recordDetails.js';

export const BOX_SIZES = ['envelope', 'small', 'medium', 'large'];
export const SERVICE_NAME = 'Shipped by the sellers';
const PROFILE_NAME = 'Seller items (JustConsignIn)';

// The prices the store charges buyers, in dollars. Blank until the store
// sets them; checkout shipping for seller items is off until then.
export function cleanShippingPrices(input = {}) {
  const money = (value) => {
    const number = Math.round(Number(String(value ?? '').replace(/[^0-9.]/g, '')) * 100) / 100;
    return Number.isFinite(number) && number > 0 && number < 1000 ? number : null;
  };
  const prices = {};
  for (const size of BOX_SIZES) prices[size] = money(input[size]);
  const extra = Math.round(Number(String(input.extraItem ?? '').replace(/[^0-9.]/g, '')) * 100) / 100;
  prices.extraItem = Number.isFinite(extra) && extra >= 0 && extra < 1000 ? extra : 0;
  return prices;
}

export function pricesReady(prices) {
  return Boolean(prices) && BOX_SIZES.every((size) => Number(prices[size]) > 0);
}

const WEIGHT_LIMITS = { envelope: 500, small: 2000, medium: 5000, large: Infinity };

// Which of the store's box sizes a packed item counts as: the box the
// seller picked, or bigger if it is heavier than that box allows.
export function boxSizeOf(parcel, grams) {
  const type = PARCEL_TYPES.find((entry) => entry.id === parcel?.type);
  let size = BOX_SIZES.includes(type?.id) ? type.id : '';
  if (!size) {
    // Their own box: the smallest standard box it fits in.
    const sides = [parcel?.lengthCm, parcel?.widthCm, parcel?.heightCm].map((side) => Number(side) || 0).sort((a, b) => b - a);
    size = BOX_SIZES.find((name) => {
      const box = PARCEL_TYPES.find((entry) => entry.id === name);
      const fit = [box.lengthCm, box.widthCm, box.heightCm].sort((a, b) => b - a);
      return sides[0] && sides.every((side, index) => side <= fit[index]);
    }) || (sides[0] ? 'large' : '');
  }
  const weight = Number(parcel?.weightG) || Number(grams) || 0;
  const byWeight = BOX_SIZES.find((name) => weight <= WEIGHT_LIMITS[name]) || 'large';
  if (!size) return byWeight;
  return BOX_SIZES.indexOf(byWeight) > BOX_SIZES.indexOf(size) ? byWeight : size;
}

// The price for a cart's seller items, in cents. lines: [{ sellerKey,
// size, quantity }]. Each seller: the biggest box, plus the extra-item price
// for every other item. Sellers are added together.
export function quoteCents(lines, prices) {
  const sellers = new Map();
  for (const line of lines) {
    const entry = sellers.get(line.sellerKey) || { biggest: '', count: 0 };
    if (BOX_SIZES.indexOf(line.size) > BOX_SIZES.indexOf(entry.biggest)) entry.biggest = line.size;
    entry.count += Math.max(1, Number(line.quantity) || 1);
    sellers.set(line.sellerKey, entry);
  }
  let cents = 0;
  for (const entry of sellers.values()) {
    const box = Number(prices[entry.biggest || 'small']) || 0;
    cents += Math.round(box * 100) + Math.round((Number(prices.extraItem) || 0) * 100) * (entry.count - 1);
  }
  return { cents, sellers: sellers.size };
}

// ---------------------------------------------------------------------------
// Checkout: Shopify asks the app for a price.

export function verifyShopifyHmac(rawBody, hmac, secret) {
  if (!hmac || !secret) return false;
  const digest = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64');
  const a = Buffer.from(digest);
  const b = Buffer.from(String(hmac));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const ITEMS_QUERY = `#graphql
  query SellerShippingItems($after: String) {
    metaobjects(type: "consignment_item", first: 250, after: $after) {
      nodes { handle fields { key value } }
      pageInfo { hasNextPage endCursor }
    }
    shop { metafield(namespace: "justconsignin", key: "seller_program") { value } }
  }
`;

const cache = new Map(); // shop -> { at, bySku, prices, labelPaidBy }

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) {
    const message = Array.isArray(payload.errors) ? payload.errors.map((error) => error.message).join(', ') : String(payload.errors.message || payload.errors);
    throw new Error(message);
  }
  return payload.data;
}

// Seller items by SKU, and the store's prices. Kept for two minutes so a
// buyer changing their address doesn't reload everything.
async function shippingData(admin, shop) {
  const saved = cache.get(shop);
  if (saved && Date.now() - saved.at < 120000) return saved;
  const bySku = new Map();
  let prices = null;
  let labelPaidBy = 'buyer';
  let after = null;
  for (let page = 0; page < 8; page += 1) {
    const data = await run(admin, ITEMS_QUERY, { after });
    if (!prices) {
      try {
        const program = JSON.parse(data.shop?.metafield?.value || '{}');
        prices = cleanShippingPrices(program.shippingPrices || {});
        labelPaidBy = program.labelPaidBy === 'seller' ? 'seller' : 'buyer';
      } catch { prices = cleanShippingPrices({}); }
    }
    for (const node of data.metaobjects.nodes) {
      const value = Object.fromEntries(node.fields.map((field) => [field.key, field.value]));
      const details = parseItemDetails(value.notes);
      if (details.source !== 'seller') continue;
      const sku = String(value.item_number || node.handle).trim().toLowerCase();
      bySku.set(sku, { sellerKey: value.consignor || node.handle, parcel: details.parcel });
    }
    if (!data.metaobjects.pageInfo.hasNextPage) break;
    after = data.metaobjects.pageInfo.endCursor;
  }
  const fresh = { at: Date.now(), bySku, prices, labelPaidBy };
  cache.set(shop, fresh);
  return fresh;
}

export function forgetShippingData(shop) {
  cache.delete(shop);
}

function freeRate(rate) {
  return [{
    service_name: SERVICE_NAME,
    service_code: 'JCI_SELLERS_FREE',
    total_price: '0',
    currency: rate?.currency || 'CAD',
    description: 'Free shipping, straight from the seller',
  }];
}

// The rate Shopify shows the buyer. When sellers pay for their labels (or
// the prices were cleared), shipping is free for the buyer, so seller items
// can always be checked out.
export async function sellerShippingRates(admin, shop, rate) {
  const { bySku, prices, labelPaidBy } = await shippingData(admin, shop);
  const anySeller = (rate?.items || []).some((entry) => bySku.has(String(entry.sku || '').trim().toLowerCase()));
  if (!anySeller) return [];
  if (labelPaidBy === 'seller' || !pricesReady(prices)) return freeRate(rate);
  const lines = (rate?.items || [])
    .filter((entry) => entry.requires_shipping !== false)
    .map((entry) => ({ entry, found: bySku.get(String(entry.sku || '').trim().toLowerCase()) }))
    // Only seller items: the store's own items keep the store's shipping.
    .filter(({ found }) => found)
    .map(({ entry, found }) => ({
      sellerKey: found.sellerKey,
      size: boxSizeOf(found.parcel, entry.grams),
      quantity: entry.quantity,
    }));
  if (!lines.length) return [];
  const { cents, sellers } = quoteCents(lines, prices);
  return [{
    service_name: SERVICE_NAME,
    service_code: 'JCI_SELLERS',
    total_price: String(cents),
    currency: rate?.currency || 'CAD',
    description: sellers > 1 ? `Ships from ${sellers} sellers, each in their own package` : 'Ships straight from the seller',
  }];
}

// ---------------------------------------------------------------------------
// Setup in the store, when the store saves its prices.

const CARRIERS_QUERY = `#graphql
  query AppCarriers { carrierServices(first: 50) { nodes { id name callbackUrl active } } }
`;
const CARRIER_CREATE = `#graphql
  mutation AppCarrierCreate($input: DeliveryCarrierServiceCreateInput!) {
    carrierServiceCreate(input: $input) { carrierService { id } userErrors { field message } }
  }
`;
const PROFILES_QUERY = `#graphql
  query AppProfiles { deliveryProfiles(first: 50) { nodes { id name } } }
`;
const PROFILE_CREATE = `#graphql
  mutation SellerProfileCreate($profile: DeliveryProfileInput!) {
    deliveryProfileCreate(profile: $profile) { profile { id } userErrors { field message } }
  }
`;
const PROFILE_UPDATE = `#graphql
  mutation SellerProfileAdd($id: ID!, $profile: DeliveryProfileInput!) {
    deliveryProfileUpdate(id: $id, profile: $profile) { profile { id } userErrors { field message } }
  }
`;
const SELLER_VARIANTS_QUERY = `#graphql
  query SellerVariants($after: String) {
    products(first: 100, after: $after, query: "tag:'Ships from seller'") {
      nodes { variants(first: 20) { nodes { id } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const PRODUCT_VARIANTS_QUERY = `#graphql
  query ProductVariants($id: ID!) { product(id: $id) { variants(first: 20) { nodes { id } } } }
`;

function problemsOf(result) {
  return (result?.userErrors || []).map((entry) => entry.message).join(', ');
}

export function callbackUrl() {
  return `${String(process.env.SHOPIFY_APP_URL || '').replace(/\/$/, '')}/carrier/rates`;
}

async function ensureCarrier(admin) {
  const url = callbackUrl();
  const data = await run(admin, CARRIERS_QUERY);
  const mine = (data.carrierServices?.nodes || []).find((entry) => entry.callbackUrl === url || entry.name === SERVICE_NAME);
  if (mine) return mine.id;
  const created = await run(admin, CARRIER_CREATE, {
    input: { name: SERVICE_NAME, callbackUrl: url, active: true, supportsServiceDiscovery: true },
  });
  const problem = problemsOf(created.carrierServiceCreate);
  if (problem) throw new Error(problem);
  return created.carrierServiceCreate.carrierService.id;
}

async function allSellerVariants(admin) {
  const ids = [];
  let after = null;
  for (let page = 0; page < 20; page += 1) {
    const data = await run(admin, SELLER_VARIANTS_QUERY, { after });
    for (const product of data.products.nodes) ids.push(...product.variants.nodes.map((variant) => variant.id));
    if (!data.products.pageInfo.hasNextPage) break;
    after = data.products.pageInfo.endCursor;
  }
  return ids;
}

async function findProfile(admin) {
  const data = await run(admin, PROFILES_QUERY);
  return (data.deliveryProfiles?.nodes || []).find((entry) => entry.name === PROFILE_NAME)?.id || '';
}

const RULES_QUERY = `#graphql
  query SellerShippingRules { deliveryCustomizations(first: 50) { nodes { id title enabled } } }
`;
const RULE_CREATE = `#graphql
  mutation SellerShippingRule($input: DeliveryCustomizationInput!) {
    deliveryCustomizationCreate(deliveryCustomization: $input) { deliveryCustomization { id } userErrors { field message } }
  }
`;
const RULE_TITLE = 'Seller items: only seller shipping';

// The checkout rule (the app's seller-shipping-only function) that hides the
// store's own shipping choices when seller items are in the cart.
async function ensureCheckoutRule(admin) {
  const data = await run(admin, RULES_QUERY);
  if ((data.deliveryCustomizations?.nodes || []).some((entry) => entry.title === RULE_TITLE)) return;
  const created = await run(admin, RULE_CREATE, {
    input: { functionHandle: 'seller-shipping-only', title: RULE_TITLE, enabled: true },
  });
  const problem = problemsOf(created.deliveryCustomizationCreate);
  if (problem) throw new Error(problem);
}

// Turns on checkout shipping for seller items. Returns a plain message for
// the store if Shopify won't allow it.
export async function setUpSellerShipping(admin, sellerLocationId, shop) {
  if (!sellerLocationId) return { ok: false, problem: 'Choose the location seller items are stocked at first.' };
  let carrierId;
  try {
    carrierId = await ensureCarrier(admin);
  } catch (error) {
    const message = String(error?.message || error);
    if (/plan|not.*(eligible|available|allowed)|carrier.*(calculated|service)/i.test(message)) {
      return { ok: false, problem: "Your Shopify plan doesn't let apps set shipping prices at checkout. It needs the Advanced plan, the Shopify plan paid yearly, or Shopify's carrier-calculated shipping add-on." };
    }
    if (/access denied|write_shipping/i.test(message)) {
      return { ok: false, problem: "The app needs Shopify's shipping permission. Open the app and approve the update Shopify asks for." };
    }
    throw error;
  }
  const variants = await allSellerVariants(admin);
  const existing = await findProfile(admin);
  if (existing) {
    if (variants.length) {
      const updated = await run(admin, PROFILE_UPDATE, { id: existing, profile: { variantsToAssociate: variants } });
      const problem = problemsOf(updated.deliveryProfileUpdate);
      if (problem) throw new Error(problem);
    }
  } else {
    const created = await run(admin, PROFILE_CREATE, {
      profile: {
        name: PROFILE_NAME,
        locationGroupsToCreate: [{
          locations: [sellerLocationId],
          zonesToCreate: [{
            name: 'Canada and United States',
            countries: [{ code: 'CA', includeAllProvinces: true }, { code: 'US', includeAllProvinces: true }],
            methodDefinitionsToCreate: [{
              name: SERVICE_NAME,
              participant: {
                carrierServiceId: carrierId,
                adaptToNewServices: true,
                percentageOfRateFee: 0,
                participantServices: [{ name: SERVICE_NAME, active: true }],
              },
            }],
          }],
        }],
        variantsToAssociate: variants,
      },
    });
    const problem = problemsOf(created.deliveryProfileCreate);
    if (problem) throw new Error(problem);
  }
  try {
    await ensureCheckoutRule(admin);
  } catch (error) {
    console.error('Could not turn on the seller shipping checkout rule', error?.message);
    return { ok: false, problem: "Seller shipping is on, but the store's other shipping choices could not be hidden yet. Open the app and approve the update Shopify asks for, then save again." };
  }
  forgetShippingData(shop);
  return { ok: true, items: variants.length };
}

// A newly approved seller product joins the seller shipping profile.
// Never throws.
export async function addToSellerShipping(admin, productId) {
  try {
    const profileId = await findProfile(admin);
    if (!profileId || !productId) return false;
    const data = await run(admin, PRODUCT_VARIANTS_QUERY, { id: productId });
    const variants = (data.product?.variants?.nodes || []).map((variant) => variant.id);
    if (!variants.length) return false;
    const updated = await run(admin, PROFILE_UPDATE, { id: profileId, profile: { variantsToAssociate: variants } });
    const problem = problemsOf(updated.deliveryProfileUpdate);
    if (problem) throw new Error(problem);
    return true;
  } catch (error) {
    console.warn('Could not add product to seller shipping', productId, error?.message);
    return false;
  }
}
