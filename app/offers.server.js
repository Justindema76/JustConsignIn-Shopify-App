// "Make an offer": a signed-in shopper offers a price on an item.
//
// Who decides: the online seller for their own items (from their seller
// page), the store for in-store items. The store sees every offer and can
// decide any of them. Accepting makes a Shopify draft order at the offer
// price, holds the item for the buyer, and Shopify emails them a checkout
// link. Offers are kept in the app's own records (one metaobject each).

import { askShopify, everyRecord } from './all-records.server.js';
import { loadSellerPortal, findSellerByCustomer } from './seller-portal.server.js';
import { hasMarketplace } from './billing.server.js';
import { emailAbout } from './shopper-emails.server.js';
import { buttonsFor, getStoreButtons, PRODUCT_OFFERS_FIELD, productKind, productSaysNoOffers } from './store-buttons.server.js';

const TYPE = 'jci_offer';
export const OFFER_HOLD_HOURS = 48;
const OPEN = 'pending';

export class OfferError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const FIELDS = [
  { key: 'product', name: 'Item', type: 'product_reference' },
  { key: 'item_handle', name: 'Item record', type: 'single_line_text_field' },
  { key: 'consignor', name: 'Consignor', type: 'single_line_text_field' },
  { key: 'customer_id', name: 'Customer', type: 'single_line_text_field' },
  { key: 'email', name: 'Buyer email', type: 'single_line_text_field' },
  { key: 'name', name: 'Buyer name', type: 'single_line_text_field' },
  { key: 'amount', name: 'Offer', type: 'number_decimal' },
  { key: 'list_price', name: 'Price when offered', type: 'number_decimal' },
  { key: 'note', name: 'Note', type: 'multi_line_text_field' },
  { key: 'status', name: 'Status', type: 'single_line_text_field' },
  { key: 'created_at', name: 'Made', type: 'date_time' },
  { key: 'decided_at', name: 'Decided', type: 'date_time' },
  { key: 'decided_by', name: 'Decided by', type: 'single_line_text_field' },
  { key: 'draft_order', name: 'Draft order', type: 'single_line_text_field' },
  { key: 'checkout_url', name: 'Checkout link', type: 'single_line_text_field' },
];

const DEFINITION_QUERY = `#graphql
  query OfferDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id } }
`;
const CREATE_DEFINITION = `#graphql
  mutation CreateOfferDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;
const LIST_QUERY = `#graphql
  query Offers($after: String) { metaobjects(type: "jci_offer", first: 250, after: $after, sortKey: "updated_at", reverse: true) {
    nodes { id handle fields { key value } product: field(key: "product") { reference { ... on Product { title handle featuredMedia { preview { image { url } } } } } } }
    pageInfo { hasNextPage endCursor }
  } }
`;
const UPSERT = `#graphql
  mutation SaveOffer($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id handle }
      userErrors { field message }
    }
  }
`;
const PRODUCT_QUERY = `#graphql
  query OfferProduct($id: ID!) {
    product(id: $id) {
      id title handle status totalInventory ${PRODUCT_OFFERS_FIELD}
      featuredMedia { preview { image { url } } }
      variants(first: 1) { nodes { id price } }
    }
  }
`;
const DRAFT_CREATE = `#graphql
  mutation OfferDraft($input: DraftOrderInput!) {
    draftOrderCreate(input: $input) {
      draftOrder { id invoiceUrl }
      userErrors { field message }
    }
  }
`;
const DRAFT_SEND = `#graphql
  mutation OfferInvoice($id: ID!, $email: EmailInput) {
    draftOrderInvoiceSend(id: $id, email: $email) {
      draftOrder { id }
      userErrors { field message }
    }
  }
`;

const graphql = askShopify;

const ready = new Set();
async function ensureDefinition(admin, shop) {
  const key = shop || 'shop';
  if (ready.has(key)) return;
  const found = await graphql(admin, DEFINITION_QUERY, { type: TYPE });
  if (!found.metaobjectDefinitionByType) {
    const data = await graphql(admin, CREATE_DEFINITION, {
      definition: { type: TYPE, name: 'Offer', displayNameKey: 'name', fieldDefinitions: FIELDS },
    });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  }
  ready.add(key);
}

function productGid(value) {
  const text = String(value || '').trim();
  if (/^\d{1,20}$/.test(text)) return `gid://shopify/Product/${text}`;
  return /^gid:\/\/shopify\/Product\/\d{1,20}$/.test(text) ? text : '';
}

function customerNumber(value) {
  const id = String(value || '').trim();
  return /^\d{1,20}$/.test(id) ? id : '';
}

const round2 = (value) => Math.round(Number(value) * 100) / 100;

// Checks the shopper's offer. Returns the cleaned amount or throws.
export function checkOfferAmount(rawAmount, listPrice) {
  const amount = round2(String(rawAmount ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) throw new OfferError('Enter your offer in dollars.');
  if (amount >= Number(listPrice)) throw new OfferError('Your offer is the full price or more. Just add it to your cart.');
  if (amount < Number(listPrice) * 0.3) throw new OfferError('That offer is too low for this item. Try a little higher.');
  return amount;
}

function mapOffer(node) {
  const field = Object.fromEntries((node.fields || []).map((entry) => [entry.key, entry.value]));
  return {
    id: node.handle,
    productId: field.product || '',
    product: node.product?.reference || null,
    itemHandle: field.item_handle || '',
    consignorId: field.consignor || '',
    customerId: field.customer_id || '',
    email: field.email || '',
    name: field.name || '',
    amount: Number(field.amount || 0),
    listPrice: Number(field.list_price || 0),
    note: field.note || '',
    status: field.status || OPEN,
    createdAt: field.created_at || '',
    decidedAt: field.decided_at || '',
    decidedBy: field.decided_by || '',
    draftOrderId: field.draft_order || '',
    checkoutUrl: field.checkout_url || '',
  };
}

async function listOffers(admin, shop) {
  await ensureDefinition(admin, shop);
  return (await everyRecord(admin, LIST_QUERY)).map(mapOffer);
}

async function saveOffer(admin, handle, values) {
  const fields = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: String(value ?? '') }));
  const data = await graphql(admin, UPSERT, { handle: { type: TYPE, handle }, metaobject: { fields } });
  const errors = data.metaobjectUpsert?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
}

async function loadProduct(admin, productId) {
  const data = await graphql(admin, PRODUCT_QUERY, { id: productId });
  return data.product || null;
}

function forSale(product) {
  return product && product.status === 'ACTIVE' && Number(product.totalInventory || 0) > 0;
}

// Adds item details for showing an offer, from the portal and products.
function describe(offer, portal) {
  const item = portal.items.find((entry) => entry.handle === offer.itemHandle) || null;
  const consignor = item ? portal.consignors.find((entry) => entry.id === item.consignorId) : null;
  return {
    ...offer,
    title: item?.title || offer.product?.title || '',
    itemNumber: item?.itemNumber || '',
    photo: item?.photo || offer.product?.featuredMedia?.preview?.image?.url || null,
    productUrl: item?.productHandle || offer.product?.handle ? `/products/${item?.productHandle || offer.product.handle}` : '',
    price: item ? item.price : offer.listPrice,
    ownProduct: !item && !offer.itemHandle,
    online: Boolean(consignor?.details?.customerId),
    seller: consignor ? `${consignor.firstName} ${consignor.lastName}`.trim() : '',
    sold: Boolean(item && (item.status === 'Sold' || item.status === 'Paid' || item.dateSold)),
  };
}

// --- Shopper -------------------------------------------------------------

export async function makeOffer(admin, customerIdValue, input, shop) {
  const customerId = customerNumber(customerIdValue);
  if (!(await hasMarketplace(admin, shop))) throw new OfferError('This store is not taking offers.', 403);
  if (!customerId) throw new OfferError('Sign in to make an offer.', 401);
  const productId = productGid(input.productId);
  if (!productId) throw new OfferError('That item could not be found.');
  const email = String(input.email || '').trim().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new OfferError('Your account needs an email address to make an offer.');

  const [portal, product, offers, chosen] = await Promise.all([
    loadSellerPortal(admin),
    loadProduct(admin, productId),
    listOffers(admin, shop),
    getStoreButtons(admin),
  ]);
  // No item record: one of the store's own products.
  const item = portal.items.find((entry) => entry.productId === productId) || null;
  if (!forSale(product)) throw new OfferError('This item is not for sale any more.');
  const seller = findSellerByCustomer(portal, customerId);
  if (seller && item && seller.id === item.consignorId) throw new OfferError("You can't make an offer on your own item.");
  const owner = item ? portal.consignors.find((entry) => entry.id === item.consignorId) : null;
  const kind = productKind(item, owner);
  if (!buttonsFor(chosen.settings, { kind, takesOffers: item?.details?.acceptOffers === true, offersOff: productSaysNoOffers(product) }).offer) {
    throw new OfferError(`The ${kind === 'seller' ? 'seller' : 'store'} is not taking offers on this item.`);
  }
  const listPrice = Number(product.variants?.nodes?.[0]?.price ?? item?.price);
  const amount = checkOfferAmount(input.amount, listPrice);
  const mine = offers.filter((offer) => offer.customerId === customerId && offer.productId === productId);
  if (mine.some((offer) => offer.status === OPEN)) throw new OfferError('You already have an offer waiting on this item.');
  if (mine.filter((offer) => offer.status === 'declined').length >= 3) throw new OfferError('The seller has declined 3 offers from you on this item.');

  const handle = `offer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await saveOffer(admin, handle, {
    product: productId,
    item_handle: item?.handle || '',
    consignor: item?.consignorId || '',
    customer_id: customerId,
    email,
    name: String(input.name || '').trim().slice(0, 100),
    amount: amount.toFixed(2),
    list_price: listPrice.toFixed(2),
    note: String(input.note || '').trim().slice(0, 500),
    status: OPEN,
    created_at: new Date().toISOString(),
  });
  emailAbout(admin, 'newOffer', {
    title: item?.title || product.title,
    photo: product.featuredMedia?.preview?.image?.url || '',
    amount,
    listPrice,
    name: input.name,
    note: String(input.note || '').trim().slice(0, 500),
  }, kind === 'seller' ? owner : null);
  return { amount };
}

// The shopper's own offers, newest first, for their watch list page.
export async function myOffers(admin, customerIdValue, shop) {
  const customerId = customerNumber(customerIdValue);
  if (!customerId) return [];
  const [portal, offers] = await Promise.all([loadSellerPortal(admin), listOffers(admin, shop)]);
  return offers
    .filter((offer) => offer.customerId === customerId)
    .map((offer) => describe(offer, portal))
    .map((offer) => ({
      id: offer.id,
      title: offer.title,
      photo: offer.photo,
      productUrl: offer.productUrl,
      amount: offer.amount,
      price: offer.price,
      status: offer.status,
      createdAt: offer.createdAt,
      checkoutUrl: offer.status === 'accepted' ? offer.checkoutUrl : '',
    }));
}

// --- Seller and store ------------------------------------------------------

// Offers on one online seller's items, for their seller page.
export async function sellerOffers(admin, customerIdValue, shop) {
  const portal = await loadSellerPortal(admin);
  const seller = findSellerByCustomer(portal, customerNumber(customerIdValue));
  if (!seller) return [];
  const offers = await listOffers(admin, shop);
  return offers
    .filter((offer) => offer.consignorId === seller.id)
    .map((offer) => describe(offer, portal))
    .map((offer) => ({
      id: offer.id,
      title: offer.title,
      photo: offer.photo,
      productUrl: offer.productUrl,
      amount: offer.amount,
      price: offer.price,
      earnings: Math.round(offer.amount * seller.commissionPct) / 100,
      note: offer.note,
      status: offer.status,
      createdAt: offer.createdAt,
      buyer: (offer.name || 'A shopper').split(' ')[0],
    }));
}

// Every offer, for the store's Offers screen.
export async function allOffers(admin, shop) {
  const [portal, offers] = await Promise.all([loadSellerPortal(admin), listOffers(admin, shop)]);
  return { currencyCode: portal.shop.currencyCode, offers: offers.map((offer) => describe(offer, portal)) };
}

// Accept or decline one offer. by: 'seller' (with their customer id) or
// 'store'. Accepting holds the item for the buyer and Shopify emails them
// a checkout link at the offer price.
export async function decideOffer(admin, { offerId, accept, by, customerId }, shop) {
  const offers = await listOffers(admin, shop);
  const offer = offers.find((entry) => entry.id === String(offerId || ''));
  if (!offer) throw new OfferError('That offer could not be found.', 404);
  const portal = await loadSellerPortal(admin);
  if (by === 'seller') {
    const seller = findSellerByCustomer(portal, customerNumber(customerId));
    if (!seller || seller.id !== offer.consignorId) throw new OfferError('That offer could not be found.', 404);
  }
  if (offer.status !== OPEN) throw new OfferError('This offer was already answered.');

  const now = new Date().toISOString();
  if (!accept) {
    await saveOffer(admin, offer.id, { status: 'declined', decided_at: now, decided_by: by });
    const about = describe(offer, portal);
    emailAbout(admin, 'offerDeclined', {
      title: about.title || 'your item',
      photo: about.photo || '',
      amount: offer.amount,
      listPrice: about.price,
      email: offer.email,
      handle: about.productUrl.replace('/products/', ''),
    });
    return { status: 'declined' };
  }

  const product = await loadProduct(admin, offer.productId);
  if (!forSale(product)) {
    await saveOffer(admin, offer.id, { status: 'closed', decided_at: now, decided_by: by });
    throw new OfferError('This item is not for sale any more, so the offer was closed.');
  }
  if (offers.some((entry) => entry.productId === offer.productId && entry.status === 'accepted')) {
    throw new OfferError('An offer on this item was already accepted. Wait for that buyer to check out or for the hold to end.');
  }
  const variant = product.variants?.nodes?.[0];
  const price = Number(variant?.price || 0);
  const discount = round2(price - offer.amount);
  if (!variant?.id || discount <= 0) throw new OfferError('This offer no longer works with the item price. Decline it and ask for a new one.');

  const holdUntil = new Date(Date.now() + OFFER_HOLD_HOURS * 3600 * 1000).toISOString();
  const created = await graphql(admin, DRAFT_CREATE, {
    input: {
      email: offer.email,
      note: `Accepted offer ${offer.id} on ${product.title}.`,
      tags: ['Offer'],
      reserveInventoryUntil: holdUntil,
      lineItems: [{
        variantId: variant.id,
        quantity: 1,
        appliedDiscount: { valueType: 'FIXED_AMOUNT', value: discount, title: 'Accepted offer' },
      }],
    },
  });
  const createErrors = created.draftOrderCreate?.userErrors || [];
  if (createErrors.length) throw new Error(createErrors.map((error) => error.message).join(', '));
  const draft = created.draftOrderCreate.draftOrder;
  // The invoice goes out before the buyer gave an address, so Shopify prints
  // $0.00 shipping on it. Say what really happens.
  const sent = await graphql(admin, DRAFT_SEND, {
    id: draft.id,
    email: {
      to: offer.email,
      subject: 'Your offer was accepted. Shipping will be determined at checkout.',
      customMessage: 'Your offer was accepted. SHIPPING WILL BE DETERMINED AT CHECKOUT: it is not in the total below. You see the cost and choose it once you enter your address.',
    },
  });
  const sendErrors = sent.draftOrderInvoiceSend?.userErrors || [];
  await saveOffer(admin, offer.id, {
    status: 'accepted',
    decided_at: now,
    decided_by: by,
    draft_order: draft.id,
    checkout_url: draft.invoiceUrl || '',
  });
  if (sendErrors.length) {
    console.warn('Offer invoice email', sendErrors.map((error) => error.message).join(', '));
    return { status: 'accepted', emailed: false };
  }
  return { status: 'accepted', emailed: true };
}
