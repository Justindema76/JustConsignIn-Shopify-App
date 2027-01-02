// The seller page on the merchant's storefront ("Sell with us").
//
// Shopify forwards yourstore.com/apps/sell to this app (an app proxy) and
// signs every request, including which customer is signed in. Sellers use
// the store's normal customer login; this app never handles passwords.
//
// Everything a seller does is checked here against the signed-in customer:
// a seller only ever sees and changes their own record and items.

import { askShopify, everyRecord } from './all-records.server.js';
import { storeToday } from './store-day.server.js';
import { cleanShopHandle, ensureSellerStore, sellerStoreHandle, sellerStorePath, shopHandleProblem } from './seller-store.server.js';
import { setSellerProductFields } from './seller-metafields.server.js';
import { setItemOffersField } from './item-metafields.server.js';
import { hasMarketplace } from './billing.server.js';
import { ensureMetaobjectsInstalled } from './metaobjects.server.js';
import { parseSellerProgram, sellerRules } from './seller-program.server.js';
import {
  DECLINED,
  PARCEL_TYPES,
  parcelProblem,
  toProfileLink,
  SUBMITTED,
  cleanSellerApplication,
  missingSellerPolicies,
  shipDaysFor,
  consignorDetails,
  itemDetails,
  parseConsignorDetails,
  parseItemDetails,
  ITEM_SPECIFICS,
  MIN_PHOTOS,
  PHOTO_HINTS,
  SIZED_KINDS,
  cleanSpecifics,
  cleanQuantity,
  MAX_QUANTITY,
} from './lib/recordDetails.js';
import { readLiveListing, updateLiveListing } from './seller-listing.server.js';
import { CARRIERS, buyLabel, cleanLabelCost, cleanTracking, freshLabelLinks, fulfillItem, itemShipping, loadOrders, sellerOrigin } from './seller-orders.server.js';
import { labelCostOf } from './lib/earnings.js';
import { catchUpSales } from './order-sync.server.js';

const MAX_PHOTOS = 12;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const CONDITIONS = ['New with tags', 'New without tags', 'Like new', 'Good', 'Fair'];
const MIN_DESCRIPTION = 30;

const PORTAL_ITEM_FIELDS = `
  id
  handle
  fields {
    key
    jsonValue
    reference {
      ... on MediaImage { id image { url } }
      ... on Product { id status handle totalInventory }
    }
  }
`;

// Page one of everything; the two below fetch the rest for bigger stores.
const PORTAL_QUERY = `#graphql
  query SellerPortal {
    shop {
      name
      myshopifyDomain
      currencyCode
      weightUnit
      sellerProgramSetting: metafield(namespace: "justconsignin", key: "seller_program") { value }
    }
    consignors: metaobjects(type: "consignor", first: 250) {
      nodes { id handle fields { key jsonValue } }
      pageInfo { hasNextPage endCursor }
    }
    items: metaobjects(type: "consignment_item", first: 250) {
      nodes { ${PORTAL_ITEM_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const MORE_CONSIGNORS_QUERY = `#graphql
  query MoreSellerPortalConsignors($after: String) {
    metaobjects(type: "consignor", first: 250, after: $after) {
      nodes { id handle fields { key jsonValue } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const MORE_ITEMS_QUERY = `#graphql
  query MoreSellerPortalItems($after: String) {
    metaobjects(type: "consignment_item", first: 250, after: $after) {
      nodes { ${PORTAL_ITEM_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const UPSERT_MUTATION = `#graphql
  mutation UpsertSellerRecord($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id handle }
      userErrors { field message }
    }
  }
`;

const DELETE_MUTATION = `#graphql
  mutation DeleteSellerItem($id: ID!) {
    metaobjectDelete(id: $id) {
      deletedId
      userErrors { field message }
    }
  }
`;

const STAGED_UPLOAD_MUTATION = `#graphql
  mutation PrepareSellerPhoto($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { field message }
    }
  }
`;

const FILE_CREATE_MUTATION = `#graphql
  mutation SaveSellerPhoto($files: [FileCreateInput!]!) {
    fileCreate(files: $files) {
      files { id }
      userErrors { field message }
    }
  }
`;

export class SellerError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const graphql = askShopify;

function assertNoErrors(result, operation) {
  const errors = result?.userErrors || [];
  if (errors.length) {
    throw new Error(`${operation}: ${errors.map((error) => error.message).join(', ')}`);
  }
}

function values(node) {
  return Object.fromEntries(node.fields.map((entry) => [entry.key, entry.jsonValue]));
}

function references(node) {
  return Object.fromEntries(
    node.fields.filter((entry) => entry.reference).map((entry) => [entry.key, entry.reference]),
  );
}


function text(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

function safeHandle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

function field(key, value) {
  if (value === undefined || value === null || value === '') return null;
  return { key, value: String(value) };
}

async function upsert(admin, type, handle, fields) {
  const data = await graphql(admin, UPSERT_MUTATION, {
    handle: { type, handle },
    metaobject: { fields: fields.filter(Boolean) },
  });
  assertNoErrors(data.metaobjectUpsert, 'Could not save');
  return data.metaobjectUpsert.metaobject;
}

function mapConsignor(node) {
  const value = values(node);
  const details = parseConsignorDetails(value.notes);
  return {
    id: node.id,
    handle: node.handle,
    number: Number(value.number) || 0,
    firstName: value.first_name || '',
    lastName: value.last_name || '',
    phone: value.phone || '',
    email: value.email || '',
    dateJoined: value.date_joined || '',
    commissionPct: Number(value.commission_pct ?? 50),
    details,
  };
}

function mapItem(node) {
  const value = values(node);
  const reference = references(node);
  const details = parseItemDetails(value.notes);
  const product = reference.shopify_product;
  return {
    id: node.id,
    handle: node.handle,
    itemNumber: value.item_number || node.handle,
    consignorId: value.consignor || '',
    title: value.shopify_title || value.description || '',
    category: value.category || '',
    brand: value.brand || details.brand || '',
    size: value.size || '',
    condition: value.condition || '',
    price: Number(value.shopify_price ?? value.price ?? 0),
    commissionPct: Number(value.commission_pct ?? 50),
    status: value.status || 'Draft',
    photo: reference.photo?.image?.url || null,
    productId: product?.id || '',
    productHandle: product?.handle || '',
    productActive: product?.status === 'ACTIVE',
    stockLeft: product?.totalInventory == null ? null : Number(product.totalInventory),
    salePrice: value.sale_price == null ? null : Number(value.sale_price),
    dateSold: value.date_sold || '',
    orderId: value.order_id || '',
    orderName: value.order_name || '',
    paidOut: value.paid_out === true || value.paid_out === 'true',
    details,
  };
}

// What the seller sees for each item: plain words, no internal statuses.
function sellerStage(item) {
  if (item.status === SUBMITTED) return 'waiting';
  if (item.status === DECLINED) return 'declined';
  if (item.paidOut) return 'paid';
  if (item.status === 'Sold' || item.status === 'Paid' || item.dateSold) return 'sold';
  if (item.productActive) return 'live';
  return 'other';
}

function forSeller(item) {
  const stage = sellerStage(item);
  const sold = stage === 'sold' || stage === 'paid';
  const salePrice = sold ? Number(item.salePrice ?? item.price) : null;
  return {
    id: item.handle,
    itemNumber: item.itemNumber,
    title: item.title,
    brand: item.brand,
    size: item.size,
    condition: item.condition,
    price: item.price,
    photo: item.photo,
    stage,
    declineReason: stage === 'declined' ? item.details.declineReason || '' : '',
    submittedAt: item.details.submittedAt || '',
    productUrl: stage === 'live' && item.productHandle ? `/products/${item.productHandle}` : '',
    dateSold: sold ? item.dateSold : '',
    salePrice,
    // Their share, less the label when the store has sellers pay for labels.
    earnings: sold ? Math.round(salePrice * item.commissionPct - labelCostOf(item) * 100) / 100 : null,
    shipping: item.shipping || null,
    acceptOffers: item.details.acceptOffers === true,
    quantity: item.details.quantity || 1,
    // Live listings with more than one: how many are still for sale.
    left: stage === 'live' && (item.details.quantity || 1) > 1 ? item.stockLeft : null,
    unitsSold: sold ? item.details.unitsSold || 1 : null,
    canEdit: ['waiting', 'declined', 'live'].includes(stage),
  };
}

// Seller items that sold and are not paid out yet: the ones that may still
// need shipping. Adds where each stands from its Shopify order.
async function withShipping(admin, items, program, sellers) {
  const needs = items.filter((item) =>
    item.details.source === 'seller'
    && item.orderId
    && !item.paidOut
    && (item.status === 'Sold' || item.dateSold));
  if (!needs.length) return { addressAllowed: true };
  let loaded = { orders: new Map(), addressAllowed: true };
  try {
    loaded = await loadOrders(admin, needs.map((item) => item.orderId));
  } catch (error) {
    console.error('Could not load seller orders', error);
  }
  for (const item of needs) {
    item.shipping = itemShipping(item, loaded.orders.get(item.orderId), {
      shipWithinDays: shipDaysFor(sellers.find((entry) => entry.id === item.consignorId), program),
      addressAllowed: loaded.addressAllowed,
    });
    item.order = loaded.orders.get(item.orderId) || null;
  }
  // Shopify's print links can expire: get fresh ones for bought labels.
  const labelled = needs.filter((item) => item.shipping?.labelId);
  if (labelled.length) {
    const links = await freshLabelLinks(admin, labelled.map((item) => item.shipping.labelId));
    for (const item of labelled) item.shipping.labelUrl = links.get(item.shipping.labelId) || item.shipping.labelUrl;
  }
  return { addressAllowed: loaded.addressAllowed };
}

async function loadPortal(admin) {
  const data = await graphql(admin, PORTAL_QUERY);
  const [consignorNodes, itemNodes] = await Promise.all([
    everyRecord(admin, MORE_CONSIGNORS_QUERY, { first: data.consignors }),
    everyRecord(admin, MORE_ITEMS_QUERY, { first: data.items }),
  ]);
  const program = parseSellerProgram(data.shop.sellerProgramSetting?.value);
  // Sell with us is part of the Marketplace plan.
  if (program.enabled && !(await hasMarketplace(admin, data.shop.myshopifyDomain))) program.enabled = false;
  return {
    shop: data.shop,
    program,
    consignors: consignorNodes.map(mapConsignor),
    items: itemNodes.map(mapItem),
    severalPages: Boolean(data.consignors.pageInfo?.hasNextPage || data.items.pageInfo?.hasNextPage),
  };
}

function findSeller(portal, customerId) {
  if (!customerId) return null;
  return portal.consignors.find((entry) => entry.details.customerId === String(customerId)) || null;
}

export async function getSellerState(admin, customerId) {
  let portal = await loadPortal(admin);
  let seller = findSeller(portal, customerId);
  if (seller && (seller.details.sellerStatus || 'approved') === 'approved') {
    const mine = portal.items.filter((item) => item.consignorId === seller.id && item.productActive);
    if (mine.length && await catchUpSales(admin, mine)) {
      portal = await loadPortal(admin);
      seller = findSeller(portal, customerId);
    }
  }
  const base = {
    shopName: portal.shop.name,
    currencyCode: portal.shop.currencyCode,
    // Sellers start in the units the store uses; they can switch.
    imperial: ['POUNDS', 'OUNCES'].includes(portal.shop.weightUnit),
    enabled: portal.program.enabled,
    signedIn: Boolean(customerId),
    sellerShare: portal.program.sellerShare,
    shipWithinDays: shipDaysFor(seller, portal.program),
    terms: sellerRules({ ...portal.program, shipWithinDays: shipDaysFor(seller, portal.program) }),
    returnDays: portal.program.returnDays,
    categories: portal.program.categories.map((entry) => entry.name),
    parcelTypes: PARCEL_TYPES,
    conditions: CONDITIONS,
    itemCategories: portal.program.categories,
    specifics: ITEM_SPECIFICS,
    sizedKinds: SIZED_KINDS,
    photoHints: PHOTO_HINTS,
    minPhotos: MIN_PHOTOS,
    minDescription: MIN_DESCRIPTION,
    maxPhotos: MAX_PHOTOS,
    carriers: CARRIERS,
  };
  if (!seller) return { ...base, seller: null };

  const status = seller.details.sellerStatus || 'approved';
  const own = status === 'approved' ? portal.items.filter((item) => item.consignorId === seller.id) : [];
  await withShipping(admin, own, portal.program, portal.consignors);
  return { ...base, ...summarizeSeller(seller, own) };
}

// One seller's dashboard: their items in plain stages and their totals.
// The seller page and the owner's Sellers screen both use this.
function summarizeSeller(seller, own) {
  const status = seller.details.sellerStatus || 'approved';
  const items = status === 'approved'
    ? own
      .map(forSeller)
      .filter((item) => item.stage !== 'other')
      .sort((a, b) => String(b.submittedAt || b.dateSold).localeCompare(String(a.submittedAt || a.dateSold)))
    : [];
  const owed = items
    .filter((item) => item.stage === 'sold')
    .reduce((sum, item) => sum + (item.earnings || 0), 0);
  const paid = items
    .filter((item) => item.stage === 'paid')
    .reduce((sum, item) => sum + (item.earnings || 0), 0);

  return {
    seller: {
      firstName: seller.firstName,
      status,
      sellerShare: seller.commissionPct,
      storePath: status === 'approved' && seller.number ? sellerStorePath({ ...seller.details, number: seller.number }) : '',
      profile: sellerProfile(seller),
      policiesMissing: missingSellerPolicies(seller.details.sellerApplication),
    },
    items,
    totals: {
      owed: Math.round(owed * 100) / 100,
      paid: Math.round(paid * 100) / 100,
      live: items.filter((item) => item.stage === 'live').length,
      waiting: items.filter((item) => item.stage === 'waiting').length,
      sold: items.filter((item) => item.stage === 'sold' || item.stage === 'paid').length,
      toShip: items.filter((item) => ['to_ship', 'late'].includes(item.shipping?.status)).length,
    },
  };
}

// Every seller's dashboard, for the store owner.
// The shop names of online sellers.
export async function sellerShopNames(admin) {
  const portal = await loadPortal(admin);
  return portal.consignors.map((consignor) => consignor.details?.sellerApplication?.shopName).filter(Boolean);
}

export async function getSellerDashboards(admin) {
  const portal = await loadPortal(admin);
  const sellers = portal.consignors.filter((entry) => entry.details.customerId);
  const ids = new Set(sellers.map((entry) => entry.id));
  const theirs = portal.items.filter((item) => ids.has(item.consignorId));
  await withShipping(admin, theirs, portal.program, portal.consignors);
  // Approved sellers who don't have their own page yet (approved before
  // there were pages) get one now, with their live items on it.
  for (const seller of sellers) {
    if ((seller.details.sellerStatus || 'approved') !== 'approved') continue;
    const productIds = theirs
      .filter((item) => item.consignorId === seller.id && item.productId)
      .map((item) => item.productId);
    await ensureSellerStore(admin, { ...seller, ...seller.details }, productIds);
  }
  return {
    currencyCode: portal.shop.currencyCode,
    sellers: sellers
      .map((seller) => {
        const view = summarizeSeller(seller, theirs.filter((item) => item.consignorId === seller.id));
        const application = seller.details.sellerApplication || {};
        return {
          id: seller.id,
          handle: seller.handle,
          number: seller.number,
          name: `${seller.firstName} ${seller.lastName}`.trim(),
          email: seller.email,
          phone: seller.phone,
          dateJoined: seller.dateJoined,
          instagram: application.instagram || '',
          facebook: application.facebook || '',
          ...view,
        };
      })
      .sort((a, b) => b.number - a.number),
  };
}

// The seller enters the carrier and tracking; the item is marked shipped in
// Shopify (the buyer gets the tracking email) and saved on the item.
export async function shipItem(admin, customerId, input) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const tracking = cleanTracking(input);
  if (tracking.problem) throw new SellerError(tracking.problem);
  const portal = await loadPortal(admin);
  const seller = findSeller(portal, customerId);
  const item = seller && (seller.details.sellerStatus || 'approved') === 'approved' && portal.items.find(
    (entry) => entry.handle === String(input.itemId || '') && entry.consignorId === seller.id,
  );
  if (!item || !item.orderId) throw new SellerError('That item is not waiting to ship.', 404);
  await withShipping(admin, [item], portal.program, portal.consignors);
  if (!['to_ship', 'late'].includes(item.shipping?.status)) {
    throw new SellerError(item.shipping?.status === 'shipped'
      ? 'This item is already marked shipped.'
      : 'That item is not waiting to ship. Contact the store.', 409);
  }
  let shipment;
  try {
    shipment = await fulfillItem(admin, item, item.order, tracking);
  } catch (error) {
    if (error.code) throw new SellerError(error.message, 409);
    console.error('Could not mark seller item shipped', error);
    throw new SellerError('Shopify did not accept that. Check the tracking number and try again.', 502);
  }
  const saved = await graphql(admin, UPSERT_MUTATION, {
    handle: { type: 'consignment_item', handle: item.handle },
    metaobject: { fields: [field('notes', itemDetails({ ...item.details, shipment }))] },
  });
  assertNoErrors(saved.metaobjectUpsert, 'Shipped, but could not save the tracking on the item');
  return shipment;
}

// The seller turns "Take offers" on or off for one of their items.
export async function setItemOffers(admin, customerId, input, shop) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  const seller = findSeller(portal, customerId);
  const item = seller && (seller.details.sellerStatus || 'approved') === 'approved' && portal.items.find(
    (entry) => entry.handle === String(input.itemId || '') && entry.consignorId === seller.id,
  );
  if (!item) throw new SellerError('That item could not be found.', 404);
  const on = input.on === true;
  const saved = await graphql(admin, UPSERT_MUTATION, {
    handle: { type: 'consignment_item', handle: item.handle },
    metaobject: { fields: [field('notes', itemDetails({ ...item.details, acceptOffers: on }))] },
  });
  assertNoErrors(saved.metaobjectUpsert, 'Could not save');
  if (item.productId) await setItemOffersField(admin, item.productId, on, shop);
  return on;
}

// The store buys a Shopify label from the seller's address to the buyer. The
// seller prints it from their page; its cost comes off their payout.
export async function buySellerLabel(admin, handle) {
  const portal = await loadPortal(admin);
  const item = portal.items.find((entry) => entry.handle === String(handle || ''));
  if (!item || item.details.source !== 'seller' || !item.orderId) throw new SellerError('That item is not a sold seller item.', 404);
  const seller = portal.consignors.find((entry) => entry.id === item.consignorId);
  if (!seller) throw new SellerError('Could not find the seller for this item.', 404);
  await withShipping(admin, [item], portal.program, portal.consignors);
  if (item.shipping?.labelId) throw new SellerError('A label was already bought for this item.', 409);
  if (!['to_ship', 'late'].includes(item.shipping?.status)) {
    throw new SellerError('This item is not waiting to ship. It may already be shipped.', 409);
  }
  let label;
  try {
    label = await buyLabel(admin, item, item.order, seller);
  } catch (error) {
    if (error.code) throw new SellerError(error.message, 409);
    console.error('Could not buy a seller label', error);
    if (/terms of service/i.test(String(error.message))) {
      throw new SellerError("Shopify Shipping's terms haven't been accepted yet. Buy one label yourself in Shopify (open the order and click Create shipping label) to accept them, then try again here.", 403);
    }
    if (/access denied|write_orders|buy_shipping_labels/i.test(String(error.message))) {
      throw new SellerError('Shopify did not allow it. Make sure Shopify Shipping is turned on and the app has its new order permission.', 403);
    }
    throw new SellerError(`Shopify could not buy the label: ${error.message}`, 502);
  }
  const saved = await graphql(admin, UPSERT_MUTATION, {
    handle: { type: 'consignment_item', handle: item.handle },
    metaobject: { fields: [field('notes', itemDetails({ ...item.details, shipment: { ...(item.details.shipment || {}), labelCost: 0, ...label, labelPaidBy: portal.program.labelPaidBy } }))] },
  });
  assertNoErrors(saved.metaobjectUpsert, 'The label was bought, but could not be saved on the item. Find it on the order in Shopify');
  return label;
}

// What Shopify charged for a label the seller pays for: comes off their payout.
export async function setLabelCost(admin, handle, input) {
  const { cost, problem } = cleanLabelCost(input);
  if (problem) throw new SellerError(problem);
  const portal = await loadPortal(admin);
  const item = portal.items.find((entry) => entry.handle === String(handle || ''));
  const shipment = item?.details.shipment;
  if (!shipment?.labelId) throw new SellerError('No label was bought for that item.', 404);
  if (shipment.labelPaidBy !== 'seller') throw new SellerError('The buyer paid for shipping on this one, so the label does not come off the seller.', 409);
  if (item.paidOut) throw new SellerError('The seller was already paid for this item.', 409);
  const saved = await graphql(admin, UPSERT_MUTATION, {
    handle: { type: 'consignment_item', handle: item.handle },
    metaobject: { fields: [field('notes', itemDetails({ ...item.details, shipment: { ...shipment, labelCost: cost } }))] },
  });
  assertNoErrors(saved.metaobjectUpsert, 'Could not save the label cost');
  return cost;
}

// Every seller item that sold and still needs shipping or payout, for the
// store owner's "Seller orders" screen.
export async function getSellerOrders(admin) {
  let portal = await loadPortal(admin);
  if (await catchUpSales(admin, portal.items)) portal = await loadPortal(admin);
  const { addressAllowed } = await withShipping(admin, portal.items, portal.program, portal.consignors);
  const sellers = new Map(portal.consignors.map((entry) => [entry.id, entry]));
  const rows = portal.items
    .filter((item) => item.shipping)
    .map((item) => {
      const seller = sellers.get(item.consignorId);
      return {
        handle: item.handle,
        itemNumber: item.itemNumber,
        title: item.title,
        photo: item.photo,
        seller: seller ? `#${seller.number} ${[seller.firstName, seller.lastName].filter(Boolean).join(' ')}`.trim() : '',
        sellerEmail: seller?.email || '',
        sellerPhone: seller?.phone || '',
        consignorId: seller?.id || '',
        // Why a label can't be bought yet, before anyone clicks.
        labelProblem: seller ? (sellerOrigin(seller).problem || '') : 'The seller for this item was not found.',
        orderId: item.orderId,
        orderName: item.orderName,
        dateSold: item.dateSold,
        salePrice: item.salePrice,
        ...item.shipping,
      };
    });
  const order = { late: 0, to_ship: 1, unknown: 2, shipped: 3, cancelled: 4 };
  rows.sort((a, b) => (order[a.status] - order[b.status]) || String(a.shipBy).localeCompare(String(b.shipBy)));
  return { rows, addressAllowed, shipWithinDays: portal.program.shipWithinDays };
}

export async function applyToSell(admin, customerId, input) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  if (!portal.program.enabled) throw new SellerError('This store is not taking new sellers right now.', 403);
  if (findSeller(portal, customerId)) throw new SellerError('You have already signed up.');

  const firstName = text(input.firstName, 80);
  const lastName = text(input.lastName, 80);
  const email = text(input.email, 200);
  const phone = text(input.phone, 40);
  const address = text(input.address, 200);
  const city = text(input.city, 100);
  const province = text(input.province, 100);
  const postalCode = text(input.postalCode, 20).toUpperCase();
  const country = text(input.country, 60);
  const application = cleanSellerApplication({
    payoutEmail: input.payoutEmail,
    categories: input.categories,
    categoryNote: input.categoryNote,
    instagram: input.instagram,
    facebook: input.facebook,
    tiktok: input.tiktok,
    youtube: input.youtube,
    website: input.website,
    shopName: input.shopName,
    bio: input.bio,
    ...Object.fromEntries(POLICY_FIELDS.map((key) => [key, input[key]])),
    otherSites: String(input.otherSites || '').split(/[\n,]+/),
    agreedAt: new Date().toISOString(),
  });
  const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

  if (!firstName || !lastName) throw new SellerError('Enter your first and last name.');
  if (!isEmail(email)) throw new SellerError('Enter a valid email address.');
  if (phone.replace(/\D/g, '').length < 10) throw new SellerError('Enter a phone number we can reach you at, with area code.');
  if (!address || !city || !province || !postalCode || !country) {
    throw new SellerError('Enter your full address: street, city, province or state, postal code and country.');
  }
  if (!isEmail(application.payoutEmail)) throw new SellerError('Enter the email you want your payouts sent to.');
  const allowed = portal.program.categories.map((entry) => entry.name);
  application.categories = application.categories.filter((entry) => allowed.includes(entry));
  if (application.categories.length === 0) throw new SellerError('Tick at least one thing you sell.');
  // Social profiles so the store can look into who is applying.
  // Never reject what people type here: turn it into a link when we can,
  // otherwise keep their words as they wrote them.
  linkSocials(application);
  checkPolicies(application);
  if (input.agree !== true && input.agree !== 'true') throw new SellerError('Please read and agree to the seller rules.');

  const setup = await ensureMetaobjectsInstalled(admin);
  if (!setup.ok) throw new Error(setup.errors.map((error) => error.message).join(', '));

  const number = Math.max(0, ...portal.consignors.map((entry) => entry.number)) + 1;
  await upsert(admin, 'consignor', `consignor-${number}-${safeHandle(`${firstName}-${lastName}`)}`, [
    field('number', number),
    field('first_name', firstName),
    field('last_name', lastName),
    field('phone', phone),
    field('email', email),
    field('date_joined', storeToday()),
    field('commission_pct', portal.program.sellerShare),
    field('notes', consignorDetails({
      address,
      city,
      province,
      postalCode,
      country,
      customerId: String(customerId),
      sellerStatus: 'pending',
      sellerAppliedAt: new Date().toISOString(),
      sellerApplication: application,
    })),
  ]);
}

// Social media and websites become links when we can tell what they are;
// otherwise their words are kept as typed. Never rejects anything.
function linkSocials(application) {
  for (const kind of ['instagram', 'facebook', 'tiktok', 'youtube', 'x']) {
    if (application[kind]) application[kind] = toProfileLink(kind, application[kind]) || application[kind];
  }
  if (application.website) application.website = toProfileLink('', application.website) || application.website;
  application.otherSites = application.otherSites.map((entry) => toProfileLink('', entry) || entry);
  return application;
}

const POLICY_FIELDS = ['sellerType', 'businessName', 'shippingPolicy', 'shippingPolicyUrl', 'returnsAccepted', 'returnsDays', 'returnsPaidBy', 'returnsPolicy', 'returnsPolicyUrl'];
const PROFILE_FIELDS = ['shopName', 'bio', 'instagram', 'tiktok', 'facebook', 'youtube', 'x', 'website', 'coverFocus', 'bannerTheme', ...POLICY_FIELDS];

// Every seller tells buyers who they are and how they ship and take
// returns. A link has to be a real one, since buyers will click it.
function checkPolicies(application) {
  for (const [key, name] of [['shippingPolicyUrl', 'shipping'], ['returnsPolicyUrl', 'returns']]) {
    if (!application[key]) continue;
    const link = toProfileLink('', application[key]);
    if (!link) throw new SellerError(`The link to your ${name} policy doesn't look right. Copy it from your browser's address bar.`);
    application[key] = link;
  }
  const missing = missingSellerPolicies(application);
  if (missing.length) throw new SellerError(`Still needed: ${missing.join(', ')}.`);
}

// What a seller sees in their "Your profile" form.
function sellerProfile(seller) {
  const application = cleanSellerApplication(seller.details.sellerApplication);
  return {
    ...Object.fromEntries(PROFILE_FIELDS.map((key) => [key, application[key] || ''])),
    otherSites: application.otherSites.join('\n'),
    photoUrl: application.photoUrl || '',
    coverUrl: application.coverUrl || '',
    shopHandle: sellerStoreHandle({ ...seller.details, number: seller.number }),
  };
}

const FILE_URL_QUERY = `#graphql
  query SellerPhotoUrl($id: ID!) {
    node(id: $id) { ... on MediaImage { fileStatus image { url } } }
  }
`;

// Shopify takes a moment to process an upload before it has a link.
async function photoUrlFor(admin, fileId) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const data = await graphql(admin, FILE_URL_QUERY, { id: fileId });
    const url = data.node?.image?.url;
    if (url) return url;
    if (data.node?.fileStatus === 'FAILED') break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new SellerError('The photo could not be processed. Try a different photo.');
}

// A seller updates their public profile: shop name, bio, social media and
// photo. Their page in the store and their products update right away.
export async function updateProfile(admin, customerId, form) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  const seller = findSeller(portal, customerId);
  if (!seller) throw new SellerError('Sign up to sell first.');
  const status = seller.details.sellerStatus || 'approved';
  if (status === 'blocked') throw new SellerError('Your seller account is not active.', 403);

  const current = cleanSellerApplication(seller.details.sellerApplication);
  const next = cleanSellerApplication({
    ...current,
    ...Object.fromEntries(PROFILE_FIELDS.map((key) => [key, form.get(key) ?? ''])),
    otherSites: String(form.get('otherSites') || '').split(/[\n,]+/),
  });
  linkSocials(next);
  checkPolicies(next);

  // A new shop link, checked the way Shopify checks a collection's link.
  const asked = form.get('shopHandle');
  if (asked != null && status === 'approved') {
    const me = { ...seller.details, number: seller.number };
    const was = sellerStoreHandle(me);
    const wanted = cleanShopHandle(asked) || `seller-${seller.number}`;
    if (wanted !== was) {
      const others = portal.consignors
        .filter((entry) => entry.id !== seller.id)
        .map((entry) => ({ ...entry.details, number: entry.number }));
      const problem = await shopHandleProblem(admin, wanted, me, others);
      if (problem) throw new SellerError(problem);
      next.oldShopHandles = [...new Set([was, ...current.oldShopHandles])].filter((entry) => entry !== wanted).slice(0, 10);
      next.shopHandle = wanted === `seller-${seller.number}` ? '' : wanted;
    }
  }

  const photo = form.get('photo');
  if (photo instanceof File && photo.size > 0) {
    if (!String(photo.type).startsWith('image/')) throw new SellerError('The photo must be an image.');
    if (photo.size > MAX_PHOTO_BYTES) throw new SellerError('The photo must be smaller than 10 MB.');
    const fileId = await uploadPhoto(admin, photo, next.shopName || `${seller.firstName} profile`);
    next.photoUrl = await photoUrlFor(admin, fileId);
  } else if (form.get('removePhoto') === 'true') {
    next.photoUrl = '';
  }
  const cover = form.get('cover');
  if (cover instanceof File && cover.size > 0) {
    if (!String(cover.type).startsWith('image/')) throw new SellerError('The cover photo must be an image.');
    if (cover.size > MAX_PHOTO_BYTES) throw new SellerError('The cover photo must be smaller than 10 MB.');
    const fileId = await uploadPhoto(admin, cover, `${next.shopName || seller.firstName} cover`);
    next.coverUrl = await photoUrlFor(admin, fileId);
  } else if (form.get('removeCover') === 'true') {
    next.coverUrl = '';
  }

  const details = { ...seller.details, sellerApplication: next };
  await upsert(admin, 'consignor', seller.handle, [field('notes', consignorDetails(details))]);

  if (status === 'approved') {
    const consignor = { ...seller, ...details, profileSaved: true };
    const productIds = portal.items
      .filter((item) => item.consignorId === seller.id && item.productId)
      .map((item) => item.productId);
    await ensureSellerStore(admin, consignor, productIds);
    await setSellerProductFields(admin, productIds, consignor);
  }
}

export async function uploadPhoto(admin, file, alt) {
  const filename = `${safeHandle(alt) || 'seller-item'}-${Date.now()}.jpg`;
  const staged = await graphql(admin, STAGED_UPLOAD_MUTATION, {
    input: [{
      resource: 'IMAGE',
      filename,
      mimeType: file.type || 'image/jpeg',
      httpMethod: 'POST',
    }],
  });
  assertNoErrors(staged.stagedUploadsCreate, 'Could not prepare the photo upload');
  const target = staged.stagedUploadsCreate.stagedTargets?.[0];
  if (!target) throw new Error('Shopify did not return a photo upload target.');

  const body = new FormData();
  for (const parameter of target.parameters) body.append(parameter.name, parameter.value);
  body.append('file', file, filename);
  const upload = await fetch(target.url, { method: 'POST', body });
  if (!upload.ok) throw new Error(`Photo upload failed (${upload.status}).`);

  const created = await graphql(admin, FILE_CREATE_MUTATION, {
    files: [{
      originalSource: target.resourceUrl,
      contentType: 'IMAGE',
      filename,
      alt: alt.slice(0, 512),
      duplicateResolutionMode: 'APPEND_UUID',
    }],
  });
  assertNoErrors(created.fileCreate, 'Could not save the photo');
  const id = created.fileCreate.files?.[0]?.id;
  if (!id) throw new Error('Shopify did not return the saved photo.');
  return id;
}

// What the seller filled in on the item form, checked. Photos are
// checked by the caller.
function readListing(form, portal, seller) {
  const title = text(form.get('title'), 120);
  const brand = text(form.get('brand'), 80);
  const size = text(form.get('size'), 40);
  const condition = CONDITIONS.includes(form.get('condition')) ? form.get('condition') : '';
  const description = text(form.get('description'), 2000);
  const chosen = portal.program.categories.find((entry) => entry.name === form.get('category'));
  if (!chosen) throw new SellerError('Choose a category.');
  const category = chosen.name;
  const shipsFrom = [seller.details.city, seller.details.province].filter(Boolean).join(', ');
  const price = Math.round(Number(form.get('price')) * 100) / 100;
  const askedQuantity = Number(form.get('quantity') || 1);
  // Collect everything missing so the seller sees it all at once.
  const missing = [];
  if (!title) missing.push('Title');
  if (!brand) missing.push('Brand (write "Unbranded" if there is none)');
  if (SIZED_KINDS.includes(chosen.kind) && !size) missing.push('Size');
  if (!condition) missing.push('Condition');
  if (description.length < MIN_DESCRIPTION) missing.push(`a description of at least ${MIN_DESCRIPTION} characters`);
  if (!Number.isFinite(price) || price <= 0) missing.push('a price above $0.00');
  if (!Number.isInteger(askedQuantity) || askedQuantity < 1 || askedQuantity > MAX_QUANTITY) {
    missing.push(`a quantity from 1 to ${MAX_QUANTITY}`);
  }

  // The extra questions for this kind of item.
  const answers = cleanSpecifics(
    chosen.kind,
    (key) => (key === 'colours' ? form.getAll('colours') : form.get(key)),
    condition,
  );
  missing.push(...answers.missing);
  const specifics = { ...answers.specifics, measureUnit: form.get('units') === 'imperial' ? 'in' : 'cm' };

  // Package size and weight, in the seller's units; stored in cm and grams.
  const imperial = form.get('units') === 'imperial';
  const toCm = (value) => Number(value) * (imperial ? 2.54 : 1);
  const parcel = {
    type: text(form.get('parcelType'), 20),
    lengthCm: toCm(form.get('length')),
    widthCm: toCm(form.get('width')),
    heightCm: toCm(form.get('height')),
    weightG: Number(form.get('weight')) * (imperial ? 453.59237 : 1000),
  };
  if (!PARCEL_TYPES.some((entry) => entry.id === parcel.type)) missing.push('the package type');
  if (!parcel.lengthCm || !parcel.widthCm || !parcel.heightCm) missing.push('the package length, width and height');
  if (!parcel.weightG) missing.push('the package weight');

  return {
    title, brand, size, condition, description, category, kind: chosen.kind, shipsFrom, price,
    quantity: cleanQuantity(askedQuantity), specifics, parcel, missing,
    acceptOffers: form.get('acceptOffers') === 'yes',
  };
}

function newPhotos(form) {
  return form.getAll('photos').filter((file) => file instanceof File && file.size > 0);
}

function checkPhotos(photos, kept = 0) {
  const total = kept + photos.length;
  if (total > MAX_PHOTOS) throw new SellerError(`Add up to ${MAX_PHOTOS} photos.`);
  for (const photo of photos) {
    if (!String(photo.type).startsWith('image/')) throw new SellerError('Photos must be images.');
    if (photo.size > MAX_PHOTO_BYTES) throw new SellerError('Each photo must be smaller than 10 MB.');
  }
}

// The fields saved on the item for what the seller posted.
function listingFields(listing, photoIds) {
  return [
    field('description', listing.title),
    field('category', listing.category),
    field('size', listing.size),
    field('condition', listing.condition),
    field('price', listing.price.toFixed(2)),
    field('brand', listing.brand),
    field('photo', photoIds[0]),
    field('shopify_title', listing.title),
    field('shopify_price', listing.price.toFixed(2)),
  ];
}

function listingDetails(listing, photoIds) {
  return {
    brand: listing.brand,
    vendor: listing.brand,
    productDescription: listing.description,
    shopifyTitle: listing.title,
    shopifyPrice: listing.price,
    sellerPhotoIds: photoIds,
    shipsFrom: listing.shipsFrom,
    parcel: listing.parcel,
    specifics: listing.specifics,
    acceptOffers: listing.acceptOffers,
    quantity: listing.quantity,
  };
}

export async function submitItem(admin, customerId, form) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  if (!portal.program.enabled) throw new SellerError('This store is not taking new items right now.', 403);
  const seller = findSeller(portal, customerId);
  if (!seller || (seller.details.sellerStatus || 'approved') !== 'approved') {
    throw new SellerError('Your seller account is not active.', 403);
  }
  // Sellers from before this was asked fill it in before their next item.
  const unfilled = missingSellerPolicies(seller.details.sellerApplication);
  if (unfilled.length) throw new SellerError(`Before you post, open Edit my profile and add ${unfilled.join(', ')}.`);

  const mine = portal.items.filter((item) => item.consignorId === seller.id);
  if (mine.filter((item) => item.status === SUBMITTED).length >= portal.program.maxWaiting) {
    throw new SellerError(`You have ${portal.program.maxWaiting} items waiting for approval. Please wait until some are reviewed.`);
  }

  const listing = readListing(form, portal, seller);
  const photos = newPhotos(form);
  if (photos.length < MIN_PHOTOS) listing.missing.push(`at least ${MIN_PHOTOS} photos`);
  if (listing.missing.length) throw new SellerError(`Still needed: ${listing.missing.join(', ')}.`);
  const parcelError = parcelProblem(listing.parcel);
  if (parcelError) throw new SellerError(parcelError);
  checkPhotos(photos);

  const setup = await ensureMetaobjectsInstalled(admin);
  if (!setup.ok) throw new Error(setup.errors.map((error) => error.message).join(', '));

  const photoIds = [];
  for (const photo of photos) photoIds.push(await uploadPhoto(admin, photo, listing.title));

  const sequence = mine
    .filter((item) => item.itemNumber.startsWith(`${seller.number}-`))
    .reduce((max, item) => Math.max(max, Number(item.itemNumber.split('-').pop()) || 0), 0) + 1;
  const itemNumber = `${seller.number}-${String(sequence).padStart(3, '0')}`;

  await upsert(admin, 'consignment_item', itemNumber, [
    field('item_number', itemNumber),
    field('consignor', seller.id),
    ...listingFields(listing, photoIds),
    field('commission_pct', seller.commissionPct),
    field('status', SUBMITTED),
    field('notes', itemDetails({
      itemNumber,
      ...listingDetails(listing, photoIds),
      locationId: seller.details.locationId || '',
      source: 'seller',
      submittedAt: new Date().toISOString(),
    })),
  ]);
}

const PHOTO_URLS_QUERY = `#graphql
  query SellerItemPhotos($ids: [ID!]!) {
    nodes(ids: $ids) { id ... on MediaImage { image { url } } }
  }
`;

function ownItem(portal, customerId, itemId) {
  const seller = findSeller(portal, customerId);
  if (!seller || (seller.details.sellerStatus || 'approved') !== 'approved') {
    throw new SellerError('Your seller account is not active.', 403);
  }
  const item = portal.items.find((entry) => entry.handle === String(itemId || '') && entry.consignorId === seller.id);
  if (!item) throw new SellerError('That item could not be found.', 404);
  const stage = sellerStage(item);
  if (!['waiting', 'declined', 'live'].includes(stage)) {
    throw new SellerError('Sold items can no longer be changed.', 409);
  }
  return { seller, item, stage };
}

// Once approved, the saved description also lists the item's details
// (condition, size, ...) after a blank line. The form shows only the
// seller's own words; the details are added back from the form's answers.
export function sellerWords(description) {
  return String(description || '').split(/\n\s*\nCondition: /)[0].trim();
}

// One item as the edit form needs it, filled in with what is saved.
export async function getEditItem(admin, customerId, itemId) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  const { item, stage } = ownItem(portal, customerId, itemId);
  const details = item.details;
  let photos = [];
  let quantity = details.quantity || 1;
  if (stage === 'live' && item.productId) {
    const live = await readLiveListing(admin, item.productId);
    if (live) {
      photos = live.photos;
      quantity = live.available || 1;
    }
  }
  if (!photos.length && details.sellerPhotoIds.length) {
    const data = await graphql(admin, PHOTO_URLS_QUERY, { ids: details.sellerPhotoIds });
    photos = (data.nodes || []).filter((node) => node?.image?.url).map((node) => ({ id: node.id, url: node.image.url }));
  }
  const specifics = details.specifics || {};
  const imperial = specifics.measureUnit === 'in';
  const parcel = details.parcel || {};
  const fromCm = (value) => (value ? String(Math.round((imperial ? value / 2.54 : value) * 10) / 10) : '');
  const spec = {};
  for (const [key, value] of Object.entries(specifics)) {
    if (['kind', 'measureUnit', 'colours'].includes(key) || value == null) continue;
    spec[key] = String(value);
  }
  return {
    id: item.handle,
    stage,
    category: portal.program.categories.some((entry) => entry.name === item.category) ? item.category : '',
    title: item.title,
    brand: item.brand,
    size: item.size,
    condition: item.condition,
    price: String(item.price || ''),
    quantity: String(quantity),
    description: sellerWords(details.productDescription),
    acceptOffers: details.acceptOffers === true,
    spec,
    colours: Array.isArray(specifics.colours) ? specifics.colours : [],
    units: imperial ? 'imperial' : 'metric',
    parcelType: parcel.type || '',
    length: fromCm(parcel.lengthCm),
    width: fromCm(parcel.widthCm),
    height: fromCm(parcel.heightCm),
    weight: parcel.weightG ? String(Math.round((imperial ? parcel.weightG / 453.59237 : parcel.weightG / 1000) * 100) / 100) : '',
    photos,
  };
}

// The seller changes an item they posted. Waiting items stay waiting; an
// item the store did not approve goes back for approval; a live item
// changes on the store right away.
export async function editItem(admin, session, customerId, form, shop) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  const { seller, item, stage } = ownItem(portal, customerId, form.get('itemId'));
  const listing = readListing(form, portal, seller);

  const live = stage === 'live' && item.productId ? await readLiveListing(admin, item.productId) : null;
  const current = live ? live.photos.map((photo) => photo.id) : item.details.sellerPhotoIds;
  const keep = form.getAll('keepPhotos').map(String).filter((id) => current.includes(id));
  const photos = newPhotos(form);
  if (keep.length + photos.length < MIN_PHOTOS) listing.missing.push(`at least ${MIN_PHOTOS} photos`);
  if (listing.missing.length) throw new SellerError(`Still needed: ${listing.missing.join(', ')}.`);
  const parcelError = parcelProblem(listing.parcel);
  if (parcelError) throw new SellerError(parcelError);
  checkPhotos(photos, keep.length);

  const added = [];
  for (const photo of photos) added.push(await uploadPhoto(admin, photo, listing.title));
  const photoIds = [...keep, ...added];

  // A live listing's quantity counts what already sold too.
  const soldBefore = portal.items.filter((entry) => entry.details.soldFrom === item.handle)
    .reduce((sum, entry) => sum + (entry.details.unitsSold || 1), 0);
  const details = {
    ...item.details,
    ...listingDetails(listing, photoIds),
    quantity: cleanQuantity(listing.quantity + (live ? soldBefore : 0)),
  };
  const fields = [...listingFields(listing, photoIds)];
  if (stage === 'declined') {
    details.declineReason = '';
    details.submittedAt = new Date().toISOString();
    fields.push(field('status', SUBMITTED));
  }

  if (live) {
    await updateLiveListing(admin, session, {
      productId: item.productId,
      live,
      item: {
        ...details,
        shopifyTitle: listing.title,
        brand: listing.brand,
        category: listing.category,
        size: listing.size,
        condition: listing.condition,
        source: 'seller',
      },
      previousCategory: item.category,
      previousType: item.details.specifics?.itemType || '',
      price: listing.price,
      available: listing.quantity,
      keepPhotoIds: keep,
      newPhotoIds: added,
      consignor: { ...seller.details, ...seller },
      shop,
      weightUnit: portal.shop.weightUnit,
    });
  }
  await upsert(admin, 'consignment_item', item.handle, [...fields, field('notes', itemDetails(details))]);
  return stage;
}

// A seller can take back an item that is still waiting, or one that was
// not approved. Live and sold items stay: the store manages those.
export async function withdrawItem(admin, customerId, handle) {
  if (!customerId) throw new SellerError('Sign in first.', 401);
  const portal = await loadPortal(admin);
  const seller = findSeller(portal, customerId);
  const item = seller && portal.items.find(
    (entry) => entry.handle === handle && entry.consignorId === seller.id,
  );
  if (!item || ![SUBMITTED, DECLINED].includes(item.status)) {
    throw new SellerError('That item can no longer be removed here.', 404);
  }
  const data = await graphql(admin, DELETE_MUTATION, { id: item.id });
  assertNoErrors(data.metaobjectDelete, 'Could not remove the item');
}

// For offers: the same view of consignors and items the seller page uses.
export const loadSellerPortal = loadPortal;

// For showing the product page buttons only. Every product page view asks, so
// a store with several pages of records reuses them for a minute instead of
// reading them all for each shopper. Offers and questions themselves are
// always checked against fresh records.
const VIEW_MS = 60 * 1000;
const views = new Map(); // shop -> { at, portal }

export function loadPortalForViewing(admin, shop) {
  const saved = views.get(shop);
  if (shop && saved && Date.now() - saved.at < VIEW_MS) return saved.portal;
  const entry = { at: Date.now(), portal: loadPortal(admin) };
  if (shop) {
    views.set(shop, entry);
    const forget = () => { if (views.get(shop) === entry) views.delete(shop); };
    entry.portal.then((portal) => { if (!portal.severalPages) forget(); }, forget);
  }
  return entry.portal;
}
export const findSellerByCustomer = findSeller;
