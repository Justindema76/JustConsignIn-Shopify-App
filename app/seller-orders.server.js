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

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) {
    const message = Array.isArray(payload.errors)
      ? payload.errors.map((error) => error.message).join(', ')
      : String(payload.errors.message || payload.errors);
    throw new Error(message);
  }
  return payload.data;
}

// Orders by id. Tries with the buyer's address first; if the app is not
// allowed to read addresses, loads the rest without it.
export async function loadOrders(admin, orderIds) {
  const ids = [...new Set(orderIds.filter((id) => /^gid:\/\/shopify\/Order\/\d+$/.test(String(id))))];
  const orders = new Map();
  if (!ids.length) return { orders, addressAllowed: true };
  let addressAllowed = true;
  let data;
  try {
    data = await run(admin, ordersQuery(true), { ids });
  } catch (error) {
    if (!isAccessError(error)) throw error;
    addressAllowed = false;
    data = await run(admin, ordersQuery(false), { ids }).catch((second) => {
      console.error('Could not read seller orders', second);
      return { nodes: [] };
    });
  }
  for (const node of data?.nodes || []) {
    if (node?.id) orders.set(node.id, node);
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
export function itemShipping(item, order, { shipWithinDays = 3, today = new Date().toISOString().slice(0, 10), addressAllowed = true } = {}) {
  const sku = item.itemNumber;
  const shipBy = shipByDate(item.dateSold, shipWithinDays);
  const saved = item.details?.shipment || null;
  const base = {
    shipBy,
    orderName: item.orderName || order?.name || '',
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

  return {
    ...base,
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
    shippedAt: new Date().toISOString().slice(0, 10),
    fulfillmentId: data.fulfillmentCreate?.fulfillment?.id || '',
  };
}
