import { askShopify } from './all-records.server.js';
import { storeToday } from './store-day.server.js';

// Seller orders: when a seller's item sells, the seller ships it.
//
// The buyer's order is read from Shopify when it is needed (it is not copied
// into the app). The seller sees where to send it and by when, enters the
// carrier and tracking number, and the app marks that one item shipped in
// Shopify, which emails the buyer the tracking.
//
// Needs the read/write_merchant_managed_fulfillment_orders scopes to mark
// items shipped, and protected customer data access (name and address) to
// read the buyer's address. Without them the pieces that need them are left
// out instead of failing the whole page.

export const CARRIERS = ['Canada Post', 'UPS', 'FedEx', 'Purolator', 'DHL Express', 'USPS', 'Other'];

const ORDER_FIELDS = `
  id
  name
  cancelledAt
  ADDRESS
  lineItems(first: 50) { nodes { id sku quantity } }
  fulfillmentOrders(first: 20) {
    nodes {
      id
      status
      lineItems(first: 50) { nodes { id remainingQuantity lineItem { id sku } } }
    }
  }
  fulfillments(first: 20) {
    createdAt
    status
    trackingInfo(first: 5) { company number url }
    fulfillmentLineItems(first: 50) { nodes { lineItem { id sku } } }
  }
`;

const ADDRESS_FIELDS = 'shippingAddress { name company address1 address2 city provinceCode zip country }';

function ordersQuery(withAddress) {
  const fields = ORDER_FIELDS.replace('ADDRESS', withAddress ? ADDRESS_FIELDS : '');
  return `#graphql
    query SellerOrders($ids: [ID!]!) {
      nodes(ids: $ids) { ... on Order { ${fields} } }
    }
  `;
}

const FULFILL_MUTATION = `#graphql
  mutation ShipSellerItem($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id status trackingInfo(first: 5) { company number url } }
      userErrors { field message }
    }
  }
`;

function sameSku(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase() && Boolean(String(a || '').trim());
}

function isAccessError(error) {
  return /access denied|not approved|protected customer|shippingAddress/i.test(String(error?.message || error));
}

const run = askShopify;

// Shopify limits how much one request may ask for.
const LOOKUP_SIZE = 15;
const inBatches = (ids) => Array.from({ length: Math.ceil(ids.length / LOOKUP_SIZE) }, (_, index) =>
  ids.slice(index * LOOKUP_SIZE, (index + 1) * LOOKUP_SIZE));

// Orders by id. Tries with the buyer's address first; if the app is not
// allowed to read addresses, loads the rest without it.
export async function loadOrders(admin, orderIds) {
  const ids = [...new Set(orderIds.filter((id) => /^gid:\/\/shopify\/Order\/\d+$/.test(String(id))))];
  const orders = new Map();
  if (!ids.length) return { orders, addressAllowed: true };
  let addressAllowed = true;
  for (const batch of inBatches(ids)) {
    let data = null;
    if (addressAllowed) {
      try {
        data = await run(admin, ordersQuery(true), { ids: batch });
      } catch (error) {
        if (!isAccessError(error)) throw error;
        addressAllowed = false;
      }
    }
    if (!addressAllowed) {
      data = await run(admin, ordersQuery(false), { ids: batch }).catch((second) => {
        console.error('Could not read seller orders', second);
        return { nodes: [] };
      });
    }
    for (const node of data?.nodes || []) {
      if (node?.id) orders.set(node.id, node);
    }
  }
  return { orders, addressAllowed };
}

export function shipByDate(dateSold, days) {
  if (!dateSold) return '';
  const start = new Date(`${String(dateSold).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return '';
  start.setUTCDate(start.getUTCDate() + Math.max(0, Number(days) || 0));
  return start.toISOString().slice(0, 10);
}

function cleanAddress(address) {
  if (!address) return null;
  const lines = [
    address.name,
    address.company,
    address.address1,
    address.address2,
    [address.city, address.provinceCode, address.zip].filter(Boolean).join(' '),
    address.country,
  ].map((line) => String(line || '').trim()).filter(Boolean);
  return lines.length ? lines : null;
}

// Where this one item stands, from its order.
// status: to_ship | late | shipped | cancelled | unknown
export function itemShipping(item, order, { shipWithinDays = 3, today = storeToday(), addressAllowed = true } = {}) {
  const sku = item.itemNumber;
  const shipBy = shipByDate(item.dateSold, shipWithinDays);
  const saved = item.details?.shipment || null;
  const base = {
    shipBy,
    orderName: item.orderName || order?.name || '',
    // A label the store bought for the seller, and what it cost them.
    labelUrl: saved?.labelUrl || '',
    labelId: saved?.labelId || '',
    labelBoughtAt: saved?.labelBoughtAt || '',
    labelCost: Number(saved?.labelCost) || 0,
    labelPaidBy: saved?.labelPaidBy || '',
    address: null,
    addressHidden: false,
    carrier: '',
    tracking: '',
    trackingUrl: '',
    shippedAt: '',
  };

  if (order?.cancelledAt) return { ...base, status: 'cancelled' };

  const fulfillment = (order?.fulfillments || []).find((entry) =>
    entry.status !== 'CANCELLED'
    && (entry.fulfillmentLineItems?.nodes || []).some((line) => sameSku(line.lineItem?.sku, sku)),
  );
  if (fulfillment) {
    const info = fulfillment.trackingInfo?.[0] || {};
    return {
      ...base,
      status: 'shipped',
      carrier: info.company || saved?.carrier || '',
      tracking: info.number || saved?.tracking || '',
      trackingUrl: info.url || saved?.trackingUrl || '',
      shippedAt: String(fulfillment.createdAt || saved?.shippedAt || '').slice(0, 10),
    };
  }
  if (saved?.tracking && !order) {
    return { ...base, status: 'shipped', carrier: saved.carrier || '', tracking: saved.tracking, trackingUrl: saved.trackingUrl || '', shippedAt: saved.shippedAt || '' };
  }
  if (!order) return { ...base, status: 'unknown' };

  // Buying a label marks the item shipped in Shopify. If the order is back to
  // unshipped, the label was voided (or the shipment cancelled): drop it so
  // nobody prints a dead label and a new one can be bought.
  const voided = Boolean(saved?.labelId);
  return {
    ...base,
    labelUrl: '',
    labelId: '',
    labelBoughtAt: '',
    labelCost: 0,
    labelVoided: voided,
    status: shipBy && today > shipBy ? 'late' : 'to_ship',
    address: addressAllowed ? cleanAddress(order.shippingAddress) : null,
    addressHidden: !addressAllowed,
  };
}

function openLineFor(order, sku) {
  for (const fulfillmentOrder of order?.fulfillmentOrders?.nodes || []) {
    if (!['OPEN', 'IN_PROGRESS'].includes(fulfillmentOrder.status)) continue;
    const line = (fulfillmentOrder.lineItems?.nodes || []).find(
      (entry) => sameSku(entry.lineItem?.sku, sku) && entry.remainingQuantity > 0,
    );
    if (line) return { fulfillmentOrderId: fulfillmentOrder.id, lineId: line.id, quantity: line.remainingQuantity };
  }
  return null;
}

export function cleanTracking(input = {}) {
  const pick = String(input.carrier || '').trim();
  const other = String(input.otherCarrier || '').trim().slice(0, 60);
  const tracking = String(input.tracking || '').replace(/\s+/g, '').slice(0, 60);
  if (!CARRIERS.includes(pick)) return { problem: 'Choose the carrier.' };
  if (pick === 'Other' && !other) return { problem: 'Write the carrier name.' };
  if (!/^[A-Za-z0-9-]{6,60}$/.test(tracking)) return { problem: 'Enter the tracking number from the label.' };
  return { carrier: pick === 'Other' ? other : pick, tracking };
}

// Marks one item shipped in Shopify and emails the buyer the tracking.
export async function fulfillItem(admin, item, order, tracking) {
  const open = openLineFor(order, item.itemNumber);
  if (!open) {
    const error = new Error('This item is already marked shipped, or the order was changed. Refresh the page.');
    error.code = 'NOT_OPEN';
    throw error;
  }
  let data;
  try {
    data = await run(admin, FULFILL_MUTATION, {
      fulfillment: {
        notifyCustomer: true,
        trackingInfo: { company: tracking.carrier, number: tracking.tracking },
        lineItemsByFulfillmentOrder: [{
          fulfillmentOrderId: open.fulfillmentOrderId,
          fulfillmentOrderLineItems: [{ id: open.lineId, quantity: open.quantity }],
        }],
      },
    });
  } catch (error) {
    if (isAccessError(error)) {
      const denied = new Error('The store has not turned on shipping from this page yet. Contact the store.');
      denied.code = 'NO_ACCESS';
      throw denied;
    }
    throw error;
  }
  const errors = data.fulfillmentCreate?.userErrors || [];
  if (errors.length) throw new Error(errors.map((entry) => entry.message).join(', '));
  const info = data.fulfillmentCreate?.fulfillment?.trackingInfo?.[0] || {};
  return {
    carrier: info.company || tracking.carrier,
    tracking: info.number || tracking.tracking,
    trackingUrl: info.url || '',
    shippedAt: storeToday(),
    fulfillmentId: data.fulfillmentCreate?.fulfillment?.id || '',
  };
}

// ---------------------------------------------------------------------------
// Shipping labels the store buys for its online sellers.
//
// The store buys a Shopify Shipping label from the seller's address to the
// buyer, at the store's Shopify rates. The seller prints it and drops the
// package off. Buying the label marks the item shipped in Shopify, which
// emails the buyer the tracking. Shopify does not tell apps what a label
// cost, so the store types the cost in once; it comes off the seller's
// payout. Needs the write_orders scope and Shopify Shipping turned on.

const SPLIT_MUTATION = `#graphql
  mutation SplitForSeller($splits: [FulfillmentOrderSplitInput!]!) {
    fulfillmentOrderSplit(fulfillmentOrderSplits: $splits) {
      fulfillmentOrderSplits { fulfillmentOrder { id } remainingFulfillmentOrder { id } }
      userErrors { field message }
    }
  }
`;

const LABEL_MUTATION = `#graphql
  mutation BuySellerLabel($input: ShippingLabelPurchaseInput!) {
    shippingLabelPurchase(shippingLabelPurchase: $input) {
      shippingLabelPurchaseResult { id status }
      userErrors { field code message }
    }
  }
`;

const LABEL_RESULT_QUERY = `#graphql
  query SellerLabelResult($id: ID!) {
    node(id: $id) {
      ... on ShippingLabelPurchaseResult {
        status
        errors { code message }
        shippingLabels {
          id
          trackingInfo { number company url }
          shippingDocuments { documentType format url }
        }
      }
    }
  }
`;

const LABEL_DOCS_QUERY = `#graphql
  query SellerLabelDocs($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ShippingLabel { id shippingDocuments { documentType url } }
    }
  }
`;

const PROVINCES = {
  alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB',
  'newfoundland and labrador': 'NL', newfoundland: 'NL', 'nova scotia': 'NS',
  'northwest territories': 'NT', nunavut: 'NU', ontario: 'ON',
  'prince edward island': 'PE', quebec: 'QC', québec: 'QC', saskatchewan: 'SK', yukon: 'YT',
};
const STATES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH',
  'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND',
  ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
};

export function countryCodeOf(country) {
  const value = String(country || '').trim().toLowerCase().replace(/\./g, '');
  if (!value || ['canada', 'ca', 'can'].includes(value)) return 'CA';
  if (['united states', 'united states of america', 'usa', 'us', 'america'].includes(value)) return 'US';
  return /^[a-z]{2}$/.test(value) ? value.toUpperCase() : '';
}

export function provinceCodeOf(province, countryCode) {
  const value = String(province || '').trim();
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  const key = value.toLowerCase().replace(/\./g, '');
  return (countryCode === 'US' ? STATES[key] : PROVINCES[key]) || '';
}

// The seller's address as Shopify wants it on the label, or a problem.
export function sellerOrigin(seller) {
  const details = seller?.details || {};
  const countryCode = countryCodeOf(details.country);
  const origin = {
    firstName: String(seller?.firstName || '').trim(),
    lastName: String(seller?.lastName || '').trim(),
    address1: String(details.address || '').trim(),
    city: String(details.city || '').trim(),
    provinceCode: provinceCodeOf(details.province, countryCode),
    zip: String(details.postalCode || '').trim().toUpperCase(),
    countryCode,
    phone: String(seller?.phone || '').trim(),
  };
  // Everything Shopify needs for the "from" address, named plainly.
  const missing = [];
  if (!origin.address1) missing.push('street address');
  if (!origin.city) missing.push('city');
  if (!origin.provinceCode) missing.push(details.province ? 'province (not recognised)' : 'province');
  if (!origin.zip) missing.push('postal code');
  if (!origin.countryCode) missing.push('country (not recognised)');
  if (origin.phone.replace(/\D/g, '').length < 10) missing.push('phone number');
  if (missing.length) {
    const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
    return { problem: `The seller's ${list} ${missing.length === 1 ? 'is' : 'are'} missing. Add ${missing.length === 1 ? 'it' : 'them'} on their consignor page.`, missing };
  }
  return { origin };
}

// The packed box the seller entered when they posted the item.
export function labelPackage(parcel) {
  const lengthCm = Number(parcel?.lengthCm) || 0;
  const widthCm = Number(parcel?.widthCm) || 0;
  const heightCm = Number(parcel?.heightCm) || 0;
  const weightG = Number(parcel?.weightG) || 0;
  if (!lengthCm || !widthCm || !heightCm || !weightG) return { problem: 'This item has no package size or weight. Add them on the item first.' };
  return {
    packageInfo: {
      customPackage: {
        type: parcel?.type === 'envelope' ? 'ENVELOPE' : 'BOX',
        dimensions: { length: lengthCm, width: widthCm, height: heightCm, unit: 'CENTIMETERS' },
        // The seller weighed it packed, so the empty-box weight is a token.
        weight: { value: Math.min(50, Math.round(weightG / 10)) || 1, unit: 'GRAMS' },
      },
    },
    totalWeight: { value: weightG, unit: 'GRAMS' },
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function labelDocUrl(label) {
  const docs = label?.shippingDocuments || [];
  return (docs.find((doc) => doc.documentType === 'LABEL') || docs[0])?.url || '';
}

// Gives this item a fulfillment order of its own, so its label covers it and
// nothing else in the order (another seller's item, or the store's own).
async function ownFulfillmentOrder(admin, order, sku) {
  const open = openLineFor(order, sku);
  if (!open) return null;
  const fulfillmentOrder = (order.fulfillmentOrders?.nodes || []).find((entry) => entry.id === open.fulfillmentOrderId);
  const others = (fulfillmentOrder?.lineItems?.nodes || []).filter(
    (line) => line.id !== open.lineId && line.remainingQuantity > 0,
  );
  if (!others.length) return open;
  const data = await run(admin, SPLIT_MUTATION, {
    splits: [{ fulfillmentOrderId: open.fulfillmentOrderId, fulfillmentOrderLineItems: [{ id: open.lineId, quantity: open.quantity }] }],
  });
  const errors = data.fulfillmentOrderSplit?.userErrors || [];
  if (errors.length) throw new Error(errors.map((entry) => entry.message).join(', '));
  const { orders } = await loadOrders(admin, [order.id]);
  const fresh = orders.get(order.id);
  // The fulfillment order that now holds only this item.
  for (const entry of fresh?.fulfillmentOrders?.nodes || []) {
    if (!['OPEN', 'IN_PROGRESS'].includes(entry.status)) continue;
    const lines = (entry.lineItems?.nodes || []).filter((line) => line.remainingQuantity > 0);
    const mine = lines.find((line) => sameSku(line.lineItem?.sku, sku));
    if (mine && lines.length === 1) return { fulfillmentOrderId: entry.id, lineId: mine.id, quantity: mine.remainingQuantity };
  }
  throw new Error('Could not separate this item from the rest of the order.');
}

// Buys the label. Returns what to save on the item.
export async function buyLabel(admin, item, order, seller) {
  const from = sellerOrigin(seller);
  if (from.problem) throw Object.assign(new Error(from.problem), { code: 'FIX_FIRST' });
  const box = labelPackage(item.details?.parcel);
  if (box.problem) throw Object.assign(new Error(box.problem), { code: 'FIX_FIRST' });
  if (!openLineFor(order, item.itemNumber)) {
    throw Object.assign(new Error('This item is already shipped, or the order was changed. Refresh the page.'), { code: 'NOT_OPEN' });
  }
  const own = await ownFulfillmentOrder(admin, order, item.itemNumber);
  const shippingDatetime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const data = await run(admin, LABEL_MUTATION, {
    input: {
      fulfillmentOrderId: own.fulfillmentOrderId,
      shippingDatetime,
      originAddress: from.origin,
      ...box,
      notifyCustomer: true,
    },
  });
  const errors = data.shippingLabelPurchase?.userErrors || [];
  if (errors.length) throw new Error(errors.map((entry) => entry.message).join(', '));
  const resultId = data.shippingLabelPurchase?.shippingLabelPurchaseResult?.id;
  if (!resultId) throw new Error('Shopify did not start the label purchase.');

  // Shopify buys it in the background; most take a few seconds.
  for (let tries = 0; tries < 20; tries += 1) {
    await wait(tries < 5 ? 1500 : 3000);
    const result = (await run(admin, LABEL_RESULT_QUERY, { id: resultId }))?.node;
    if (result?.status === 'PURCHASE_FAILED') {
      throw new Error((result.errors || []).map((entry) => entry.message).join(', ') || 'Shopify could not buy the label.');
    }
    if (result?.status === 'PURCHASED') {
      const label = result.shippingLabels?.[0];
      const info = label?.trackingInfo || {};
      return {
        labelId: label?.id || '',
        labelUrl: labelDocUrl(label),
        labelBoughtAt: storeToday(),
        labelCost: 0,
        carrier: info.company || '',
        tracking: info.number || '',
        trackingUrl: info.url || '',
        shippedAt: storeToday(),
      };
    }
  }
  throw new Error('Shopify is still buying the label. Refresh in a minute.');
}

// Fresh print links for labels (Shopify's links can expire).
export async function freshLabelLinks(admin, labelIds) {
  const ids = [...new Set(labelIds.filter((id) => /^gid:\/\/shopify\/ShippingLabel\/\d+$/.test(String(id))))];
  const links = new Map();
  if (!ids.length) return links;
  for (const batch of inBatches(ids)) {
    try {
      const data = await run(admin, LABEL_DOCS_QUERY, { ids: batch });
      for (const node of data?.nodes || []) {
        const url = labelDocUrl(node);
        if (node?.id && url) links.set(node.id, url);
      }
    } catch (error) {
      console.error('Could not load label links', error);
    }
  }
  return links;
}

export function cleanLabelCost(input) {
  const value = Number(String(input ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(value) || value <= 0 || value > 1000) return { problem: 'Enter what Shopify charged for the label, like 14.25.' };
  return { cost: Math.round(value * 100) / 100 };
}
