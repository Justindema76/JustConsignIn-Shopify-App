// The buttons shoppers see on a product page: Make an offer, Ask a question
// and Add to watch list. The store chooses in Settings which products get
// them. The app decides for each product, never the store's theme.
//
// A product is one of three kinds:
//   seller     an online seller's item (the seller answers)
//   consigned  an item a consignor brought in (the store answers)
//   own        the store's own product, with no consignor (the store answers)

import { isEmail } from './email-address.js';

const NAMESPACE = 'justconsignin';
const KEY = 'store_buttons';

export const STORE_BUTTONS_DEFAULTS = {
  offers: true, // seller and consigned items
  ownOffers: false, // the store's own products
  questions: true,
  ownQuestions: false,
  watch: true, // every product
  emailMe: true, // email the store about new offers and questions
  emailTo: '', // blank: the store's own email in Shopify
};

export function cleanStoreButtons(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const settings = Object.fromEntries(Object.entries(STORE_BUTTONS_DEFAULTS)
    .map(([key, usual]) => [key, typeof source[key] === typeof usual ? source[key] : usual]));
  const address = settings.emailTo.trim().slice(0, 200);
  return { ...settings, emailTo: isEmail(address) ? address : '' };
}

export function parseStoreButtons(value) {
  try {
    return cleanStoreButtons(typeof value === 'string' ? JSON.parse(value) : value || {});
  } catch {
    return { ...STORE_BUTTONS_DEFAULTS };
  }
}

// Which of the three kinds a product is.
export function productKind(item, consignor) {
  if (!item) return 'own';
  return consignor?.details?.customerId ? 'seller' : 'consigned';
}

// The choice kept on each Shopify product, "Takes offers": Yes or No. A
// product without one follows the store's settings.
export const PRODUCT_OFFERS_FIELD = 'takesOffers: metafield(namespace: "item", key: "accepts_offers") { value }';
export const productSaysNoOffers = (product) => /^\s*no\s*$/i.test(product?.takesOffers?.value || '');

// What one product shows. takesOffers: the online seller's own choice.
// offersOff: the store said no offers on this product.
export function buttonsFor(settings, { kind, takesOffers = false, offersOff = false, forSale = true, isOwnItem = false }) {
  const rules = cleanStoreButtons(settings);
  const own = kind === 'own';
  const open = forSale && !isOwnItem;
  return {
    offer: Boolean(open && (own ? rules.ownOffers : rules.offers) && (kind === 'seller' ? takesOffers : !offersOff)),
    ask: Boolean(open && (own ? rules.ownQuestions : rules.questions)),
    watch: rules.watch,
    askLabel: kind === 'seller' ? 'Ask the seller' : 'Ask the store',
  };
}

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

export async function getStoreButtons(admin) {
  const data = await graphql(admin, `#graphql
    query StoreButtons($namespace: String!, $key: String!) {
      shop { id name email metafield(namespace: $namespace, key: $key) { value } }
    }`, { namespace: NAMESPACE, key: KEY });
  return { shopId: data.shop.id, shopName: data.shop.name, shopEmail: data.shop.email || '', settings: parseStoreButtons(data.shop.metafield?.value) };
}

export class StoreButtonsError extends Error {}

export async function saveStoreButtons(admin, input) {
  if (input?.emailMe && String(input.emailTo || '').trim() && !isEmail(input.emailTo)) {
    throw new StoreButtonsError('Check the email address. It should be one address, with an @ sign.');
  }
  const { shopId } = await getStoreButtons(admin);
  const settings = cleanStoreButtons(input);
  const data = await graphql(admin, `#graphql
    mutation SaveStoreButtons($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) { metafields { id } userErrors { field message } }
    }`, { metafields: [{ ownerId: shopId, namespace: NAMESPACE, key: KEY, type: 'json', value: JSON.stringify(settings) }] });
  const errors = data.metafieldsSet?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  return settings;
}
