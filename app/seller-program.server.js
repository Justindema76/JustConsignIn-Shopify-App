// "Sell with us": people sign up on the store, post their own items, the
// store approves each one, and the seller ships it themselves.
//
// The store's settings for it live in one merchant-owned shop metafield,
// like the consignment locations, so they survive an app reinstall.
// It is off until the store turns it on in Settings.

import { SELL_CATEGORIES, guessKind, kindOf } from './lib/recordDetails.js';
import { cleanShippingPrices } from './seller-shipping.server.js';

const NAMESPACE = 'justconsignin';
const KEY = 'seller_program';

export const SELLER_PROGRAM_DEFAULTS = {
  enabled: false,
  sellerShare: 75, // % of the sale price the seller gets
  shipWithinDays: 3,
  maxWaiting: 20, // items one seller can have waiting for approval
  returnDays: 30, // days after delivery before a sale is paid out
  terms: '', // blank means the standard rules below
  // The categories sellers choose from, set by the store.
  categories: SELL_CATEGORIES.map((name) => ({ name, kind: guessKind(name) })),
  // The Shopify location seller items are stocked at. It should have local
  // pickup off, since sellers ship their own items. Blank: not chosen yet.
  sellerLocationId: '',
  // What buyers pay to ship seller items, per box size (blank until set).
  shippingPrices: cleanShippingPrices({}),
  // Who pays for the shipping labels the store buys for sellers: the buyer
  // at checkout (the prices above) or the seller, from their payout.
  labelPaidBy: 'buyer',
};

// Each category has a name and a kind (clothing, shoes, ...), which decides
// the extra questions sellers are asked about an item in it.
export function cleanCategories(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(/\n/);
  const seen = new Set();
  const categories = [];
  for (const entry of list) {
    const raw = entry && typeof entry === 'object' ? entry : { name: entry };
    const name = String(raw.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    // "Other" is the catch-all: a category saved as Other whose name says
    // what it is (Collectibles, Books, ...) gets that kind's questions.
    const saved = raw.kind ? kindOf(raw.kind) : '';
    categories.push({ name, kind: saved && saved !== 'other' ? saved : guessKind(name) });
  }
  return categories.length ? categories.slice(0, 50) : SELLER_PROGRAM_DEFAULTS.categories.map((entry) => ({ ...entry }));
}

export function categoryNames(program) {
  return (program?.categories || []).map((entry) => entry.name);
}

// The standard seller rules. Words in {braces} are filled in from the
// settings, so changing the share or the days updates the rules too.
export const DEFAULT_SELLER_RULES = `1. Your items. You can only list items you own and have the right to sell. No fakes or replicas, no stolen goods, nothing recalled, and nothing that is illegal to sell or ship where you or the buyer live. We can remove any listing at any time.

2. Honest listings. Your photos must be of the actual item. Show every flaw, stain or damage, and describe the condition truthfully. The price you set is the price buyers pay.

3. We approve every item. Nothing goes live until we approve it. We may edit titles and descriptions for clarity, or decline an item and tell you why.

4. When it sells, you ship. You'll be told when your item sells. Ship it within {days} days, with tracking, packed so it arrives undamaged. If you can't ship, tell us right away so we can cancel and refund the buyer. Repeated late or missed shipments will end your account.

5. Keep it available. Once an item is live, don't sell it anywhere else unless you remove it here first. If it sells here and you no longer have it, that counts as a missed shipment.

6. Your payout. You get {share}% of the sale price. We keep {storeKeeps}% for running the store and taking payment. You're paid {returnDays} days after the item is delivered to the buyer.

7. Returns. If an item arrives not as described, damaged because of poor packing, or never arrives, the buyer gets a refund, you aren't paid for that sale, and the item is returned to you. Buyers who change their mind are covered by the store's normal return policy. Your own shipping and returns policies must be true and kept up to date. They can offer buyers more than the store's policies, never less.

8. Taxes. You're responsible for reporting your own income from sales.

9. Your information. We use your details only to run your seller account, pay you and contact you about sales. Your address isn't shown to buyers.

10. Changes and ending. We may update these rules and will tell you when we do. You can stop selling at any time by removing your items. We can end any seller account that breaks these rules.`;

export function sellerRules(program) {
  const settings = program || SELLER_PROGRAM_DEFAULTS;
  const template = String(settings.terms || '').trim() || DEFAULT_SELLER_RULES;
  const values = {
    days: settings.shipWithinDays,
    share: settings.sellerShare,
    storeKeeps: 100 - settings.sellerShare,
    returnDays: settings.returnDays ?? SELLER_PROGRAM_DEFAULTS.returnDays,
  };
  return template.replace(/\{(days|share|storeKeeps|returnDays)\}/g, (match, key) => String(values[key]));
}

export function parseSellerProgram(value) {
  if (!value) return { ...SELLER_PROGRAM_DEFAULTS };
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return cleanSellerProgram({ ...SELLER_PROGRAM_DEFAULTS, ...parsed });
  } catch {
    return { ...SELLER_PROGRAM_DEFAULTS };
  }
}

function wholeNumber(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function cleanSellerProgram(input = {}) {
  return {
    enabled: input.enabled === true || input.enabled === 'true',
    sellerShare: wholeNumber(input.sellerShare, 1, 100, SELLER_PROGRAM_DEFAULTS.sellerShare),
    shipWithinDays: wholeNumber(input.shipWithinDays, 1, 30, SELLER_PROGRAM_DEFAULTS.shipWithinDays),
    maxWaiting: wholeNumber(input.maxWaiting, 1, 100, SELLER_PROGRAM_DEFAULTS.maxWaiting),
    returnDays: wholeNumber(input.returnDays, 0, 60, SELLER_PROGRAM_DEFAULTS.returnDays),
    terms: String(input.terms || '').trim() === DEFAULT_SELLER_RULES ? '' : String(input.terms || '').slice(0, 8000),
    categories: cleanCategories(input.categories),
    sellerLocationId: /^gid:\/\/shopify\/Location\/\d+$/.test(String(input.sellerLocationId || '')) ? String(input.sellerLocationId) : '',
    shippingPrices: cleanShippingPrices(input.shippingPrices || {}),
    labelPaidBy: input.labelPaidBy === 'seller' ? 'seller' : 'buyer',
  };
}

const READ_QUERY = `#graphql
  query SellerProgram($namespace: String!, $key: String!) {
    shop {
      id
      primaryDomain { url }
      metafield(namespace: $namespace, key: $key) { value }
    }
  }
`;

const SAVE_MUTATION = `#graphql
  mutation SaveSellerProgram($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const json = await response.json();
  if (json.errors?.length) {
    throw new Error(json.errors.map((error) => error.message).join(', '));
  }
  return json.data;
}

export async function getSellerProgram(admin) {
  const data = await graphql(admin, READ_QUERY, { namespace: NAMESPACE, key: KEY });
  return {
    shopId: data.shop.id,
    storefrontUrl: data.shop.primaryDomain?.url || '',
    settings: parseSellerProgram(data.shop.metafield?.value),
  };
}

export async function saveSellerProgram(admin, shopId, input) {
  const settings = cleanSellerProgram(input);
  const data = await graphql(admin, SAVE_MUTATION, {
    metafields: [{
      ownerId: shopId,
      namespace: NAMESPACE,
      key: KEY,
      type: 'json',
      value: JSON.stringify(settings),
    }],
  });
  const errors = data.metafieldsSet?.userErrors || [];
  if (errors.length) {
    throw new Error(errors.map((error) => error.message).join(', '));
  }
  return settings;
}
