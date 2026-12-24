// The in-store consignor's own page on the store's website
// (https://<store>/apps/sell/my-items): their items, what they are owed and
// what they have been paid. View only.
//
// The store makes a one-time private link for a consignor. Whoever opens it
// signs in with the store's normal customer login and connects; from then on
// that login sees that consignor's items, and the link stops working.
//
// The login is saved as portalCustomerId, not customerId: customerId means an
// online seller everywhere else in the app.

import { createHash, randomBytes } from 'node:crypto';
import { parseSellerProgram } from './seller-program.server.js';
import { itemEarnings } from './lib/earnings.js';
import { isSold, paidToDate, recordedPayoutGroups } from './lib/consignmentHelpers.js';
import { consignorDetails, isSellerSubmission, parseConsignorDetails, parseItemDetails } from './lib/recordDetails.js';

export const INVITE_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const MAX_PAGES = 40;

export class PortalError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const PAGE_QUERY = `#graphql
  query ConsignorPortalPage($type: String!, $after: String) {
    shop {
      name
      currencyCode
      ianaTimezone
      sellerProgramSetting: metafield(namespace: "justconsignin", key: "seller_program") { value }
    }
    records: metaobjects(type: $type, first: 250, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { id handle fields { key jsonValue } }
    }
  }
`;

const PICTURES_QUERY = `#graphql
  query ConsignorPortalPictures($ids: [ID!]!) {
    nodes(ids: $ids) {
      id
      ... on MediaImage { image { url(transform: { maxWidth: 200, maxHeight: 200 }) } }
      ... on Product {
        title
        status
        variants(first: 1) { nodes { price } }
        featuredMedia { ... on MediaImage { image { url(transform: { maxWidth: 200, maxHeight: 200 }) } } }
      }
    }
  }
`;

const SAVE_MUTATION = `#graphql
  mutation SaveConsignorLogin($id: ID!, $metaobject: MetaobjectUpdateInput!) {
    metaobjectUpdate(id: $id, metaobject: $metaobject) {
      metaobject { id }
      userErrors { field message }
    }
  }
`;

async function graphql(admin, query, variables = {}) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

async function everyRecord(admin, type) {
  const nodes = [];
  let shop = null;
  let after = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await graphql(admin, PAGE_QUERY, { type, after });
    shop = data.shop;
    nodes.push(...data.records.nodes);
    if (!data.records.pageInfo.hasNextPage) break;
    after = data.records.pageInfo.endCursor;
  }
  return { shop, nodes };
}

const values = (node) => Object.fromEntries(node.fields.map((entry) => [entry.key, entry.jsonValue]));

function mapConsignor(node) {
  const value = values(node);
  return {
    id: node.id,
    firstName: value.first_name || '',
    commissionPct: Number(value.commission_pct ?? 50),
    details: parseConsignorDetails(value.notes),
  };
}

function mapItem(node) {
  const value = values(node);
  const details = parseItemDetails(value.notes);
  return {
    itemNumber: value.item_number || node.handle,
    consignorId: value.consignor || '',
    title: value.shopify_title || value.description || value.item_number || 'Item',
    price: Number(value.shopify_price ?? value.price ?? 0),
    commissionPct: Number(value.commission_pct ?? 50),
    status: value.status || 'Draft',
    dateReceived: value.date_received || '',
    consignmentTerm: value.consignment_term || '',
    expiryDate: value.expiry_date || '',
    photoId: value.photo || '',
    productId: value.shopify_product || '',
    salePrice: value.sale_price == null ? null : Number(value.sale_price),
    dateSold: value.date_sold || '',
    orderId: value.order_id || '',
    paidOut: value.paid_out === true || value.paid_out === 'true',
    payoutId: details.payoutId || '',
    payoutDate: details.payoutDate || '',
    payoutMethod: details.payoutMethod || '',
    payoutReference: details.payoutReference || '',
    payoutAmount: Number(details.payoutAmount || 0),
    payoutTotal: Number(details.payoutTotal || 0),
    payoutAdjustment: Number(details.payoutAdjustment || 0),
    details,
  };
}

/* ---------- The private link ---------- */

const hashOf = (token) => createHash('sha256').update(String(token || '')).digest('hex');

// Only the scrambled form of the link is saved, so the record alone can't be
// used to get in.
export function newInvite(now = Date.now()) {
  const token = randomBytes(24).toString('base64url');
  return { token, saved: { hash: hashOf(token), expiresAt: new Date(now + INVITE_DAYS * DAY).toISOString() } };
}

export function inviteMatches(details, token, now = Date.now()) {
  const invite = details?.portalInvite;
  return Boolean(token && invite?.hash && !details.portalCustomerId
    && invite.hash === hashOf(token)
    && Date.parse(invite.expiresAt) > now);
}

/* ---------- What the consignor sees ---------- */

export function stageOf(item) {
  if (item.paidOut || item.status === 'Paid') return 'paid';
  if (isSold(item)) return 'sold';
  if (item.status === 'Returned') return 'returned';
  if (item.status === 'Donated') return 'donated';
  // A Draft waits for its Shopify product to go live. Stores that don't list
  // in Shopify leave items as Draft, and those are on the floor.
  return item.status === 'Draft' && item.productStatus && item.productStatus !== 'ACTIVE' ? 'ready' : 'sale';
}

function daysLeft(expiryDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate || '')) return null;
  return Math.round((Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
}

export function dateIn(timeZone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const cents = (value) => Math.round(value * 100) / 100;

// Only what belongs on the page goes out: no notes, buyers or order numbers.
export function portalView(consignor, items, today) {
  const share = (item) => itemEarnings(item, consignor.commissionPct);
  const list = items.map((item) => {
    const stage = stageOf(item);
    const gone = stage === 'sold' || stage === 'paid';
    return {
      number: item.itemNumber,
      title: item.title,
      photo: item.photo || '',
      stage,
      price: gone ? Number(item.salePrice ?? item.price) : item.price,
      share: stage === 'returned' || stage === 'donated' ? null : share(gone ? item : { ...item, salePrice: null }),
      dateSold: gone ? item.dateSold : '',
      datePaid: stage === 'paid' ? item.payoutDate : '',
      daysLeft: stage === 'sale' || stage === 'ready' ? daysLeft(item.expiryDate, today) : null,
      sort: item.payoutDate || item.dateSold || item.dateReceived || '',
    };
  });
  const order = { sale: 0, ready: 1, sold: 2, paid: 3, returned: 4, donated: 5 };
  list.sort((a, b) => order[a.stage] - order[b.stage] || b.sort.localeCompare(a.sort));
  list.forEach((entry) => { delete entry.sort; });

  const sum = (stages) => cents(list.filter((entry) => stages.includes(entry.stage))
    .reduce((total, entry) => total + (entry.share || 0), 0));
  const payouts = recordedPayoutGroups(items).map((group) => ({
    id: group.payoutId,
    date: group.payoutDate,
    method: group.payoutMethod,
    reference: group.payoutReference,
    adjustment: group.payoutAdjustment,
    total: cents(group.payoutTotal || group.items.reduce((total, item) => total + item.payoutAmount, 0)),
    items: group.items.map((item) => ({ title: item.title, amount: item.payoutAmount || share(item) })),
  })).sort((a, b) => b.date.localeCompare(a.date));
  const newest = [...items].sort((a, b) => b.dateReceived.localeCompare(a.dateReceived))[0];

  return {
    firstName: consignor.firstName,
    owed: sum(['sold']),
    paid: cents(paidToDate(items)),
    ifAllSell: sum(['sale', 'ready']),
    items: list,
    payouts,
    agreement: {
      share: consignor.commissionPct,
      term: newest && newest.consignmentTerm !== 'none' ? newest.consignmentTerm : '',
      paidBy: payouts[0]?.method || '',
      unsold: consignor.details.unsoldPreference || '',
    },
  };
}

// Current photo, name and price, the same ones the app shows.
async function withPictures(admin, items) {
  const ids = [...new Set(items.flatMap((item) => [item.photoId, item.productId]).filter((id) => /^gid:\/\/shopify\//.test(id)))];
  const found = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    try {
      const data = await graphql(admin, PICTURES_QUERY, { ids: ids.slice(start, start + 100) });
      for (const node of data.nodes || []) if (node?.id) found.set(node.id, node);
    } catch (error) {
      console.error('Could not load consignor item photos', error);
    }
  }
  return items.map((item) => {
    const product = found.get(item.productId);
    return {
      ...item,
      productStatus: product?.status || '',
      title: product?.title || item.title,
      price: Number(product?.variants?.nodes?.[0]?.price ?? item.price),
      photo: found.get(item.photoId)?.image?.url || product?.featuredMedia?.image?.url || '',
    };
  });
}

// What this login is at the store: an in-store consignor, an online seller,
// both or neither, and whether the store takes online sellers.
export async function loginRoles(admin, customerId, hasSelling) {
  const { shop, nodes } = await everyRecord(admin, 'consignor');
  const details = nodes.map((node) => mapConsignor(node).details);
  const id = String(customerId || '');
  return {
    consignor: Boolean(id) && details.some((entry) => entry.portalCustomerId === id),
    seller: Boolean(id) && details.some((entry) => entry.customerId === id),
    sellingOpen: Boolean(hasSelling && parseSellerProgram(shop.sellerProgramSetting?.value).enabled),
  };
}

export async function portalState(admin, customerId, token = '') {
  if (!customerId && !token) return { signedIn: false, connected: false };
  const { shop, nodes } = await everyRecord(admin, 'consignor');
  const consignors = nodes.map(mapConsignor);
  const mine = customerId && consignors.find((entry) => entry.details.portalCustomerId === String(customerId));
  if (!mine) {
    const invited = token ? consignors.find((entry) => inviteMatches(entry.details, token)) : null;
    return {
      signedIn: Boolean(customerId),
      connected: false,
      storeName: shop.name,
      invite: token ? { ok: Boolean(invited), firstName: invited?.firstName || '' } : null,
    };
  }
  const { nodes: itemNodes } = await everyRecord(admin, 'consignment_item');
  const items = await withPictures(admin, itemNodes.map(mapItem)
    .filter((item) => item.consignorId === mine.id && !isSellerSubmission(item)));
  return {
    signedIn: true,
    connected: true,
    storeName: shop.name,
    currencyCode: shop.currencyCode,
    ...portalView(mine, items, dateIn(shop.ianaTimezone)),
  };
}

async function saveDetails(admin, consignorId, details) {
  const data = await graphql(admin, SAVE_MUTATION, {
    id: consignorId,
    metaobject: { fields: [{ key: 'notes', value: consignorDetails(details) }] },
  });
  const errors = data.metaobjectUpdate?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
}

// Connects the signed-in customer to the consignor the link was made for.
export async function acceptInvite(admin, customerId, token) {
  if (!customerId) throw new PortalError('Please sign in first.', 401);
  const { nodes } = await everyRecord(admin, 'consignor');
  const consignors = nodes.map(mapConsignor);
  if (consignors.some((entry) => entry.details.portalCustomerId === String(customerId))) {
    throw new PortalError('This login is already connected to a consignor.');
  }
  const invited = consignors.find((entry) => inviteMatches(entry.details, token));
  if (!invited) throw new PortalError('This link no longer works. Ask the store for a new one.', 410);
  await saveDetails(admin, invited.id, {
    ...invited.details, portalCustomerId: String(customerId), portalInvite: null,
  });
}

// When Shopify asks for a customer's data to be erased, their login is
// disconnected. The store's own consignor record is kept.
export async function forgetCustomer(admin, customerId) {
  if (!customerId) return 0;
  const { nodes } = await everyRecord(admin, 'consignor');
  const linked = nodes.map(mapConsignor).filter((entry) => entry.details.portalCustomerId === String(customerId));
  for (const entry of linked) await saveDetails(admin, entry.id, { ...entry.details, portalCustomerId: '' });
  return linked.length;
}
