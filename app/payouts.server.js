// Works out who can be paid: reads each unpaid sale's order in Shopify for
// refunds, returns and delivery, then applies the rules in lib/payoutRules.js.

import { dateIn } from './consignor-portal.server.js';
import { itemEarnings } from './lib/earnings.js';
import { isSold } from './lib/consignmentHelpers.js';
import { isOnlineSeller } from './lib/onlineSeller.js';
import { payoutState, readDelivery } from './lib/payoutRules.js';

const DELIVERY_QUERY = `#graphql
  query PayoutDeliveries($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Order {
        id
        cancelledAt
        returnStatus
        lineItems(first: 50) { nodes { sku quantity currentQuantity } }
        fulfillments(first: 10) {
          createdAt
          status
          displayStatus
          deliveredAt
          trackingInfo(first: 3) { number }
          fulfillmentLineItems(first: 50) { nodes { lineItem { sku } } }
        }
      }
    }
  }
`;

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

async function loadDeliveries(admin, orderIds) {
  const ids = [...new Set(orderIds.filter((id) => /^gid:\/\/shopify\/Order\/\d+$/.test(String(id))))];
  const orders = new Map();
  let failed = false;
  for (let start = 0; start < ids.length; start += 15) {
    try {
      const data = await run(admin, DELIVERY_QUERY, { ids: ids.slice(start, start + 15) });
      for (const node of data.nodes || []) if (node?.id) orders.set(node.id, node);
    } catch (error) {
      failed = true;
      console.error('Could not read orders for payouts', error);
    }
  }
  return { orders, failed };
}

// Every unpaid sale with where it stands. current: { consignors, items, sellerProgram }.
export async function unpaidSales(admin, current) {
  const people = new Map(current.consignors.map((entry) => [entry.id, entry]));
  const unpaid = current.items.filter((item) => isSold(item) && !item.paidOut && people.has(item.consignorId));
  const [{ orders, failed }, zone] = await Promise.all([
    loadDeliveries(admin, unpaid.map((item) => item.orderId)),
    run(admin, '#graphql\n query StoreTime { shop { ianaTimezone } }', {}).then((data) => data.shop.ianaTimezone),
  ]);
  const toDate = (value) => dateIn(zone, new Date(value));
  const today = dateIn(zone);
  const rows = unpaid.map((item) => {
    const consignor = people.get(item.consignorId);
    const online = isOnlineSeller(consignor);
    return {
      itemId: item.id,
      consignorId: consignor.id,
      online,
      amount: itemEarnings(item, consignor.commissionPct),
      hold: Boolean(item.payoutCheck?.hold),
      ...payoutState(item, {
        online,
        delivery: readDelivery(item, orders.get(item.orderId), toDate),
        returnDays: current.sellerProgram?.returnDays,
        today,
      }),
    };
  });
  return { rows, today, ordersFailed: failed };
}

const cents = (value) => Math.round(value * 100) / 100;

// The payments asked for, checked against what is really ready now. Throws
// when anything changed since the list was shown.
export function checkedPayments(asked, rows, consignors, { needEmail = false } = {}) {
  const problem = (message) => Object.assign(new Error(message), { status: 409 });
  if (!Array.isArray(asked) || !asked.length) throw problem('Choose who to pay.');
  const seen = new Set();
  return asked.map((entry) => {
    const consignor = consignors.find((person) => person.id === entry.consignorId);
    if (!consignor || seen.has(consignor.id)) throw problem('The list changed. Refresh it and try again.');
    seen.add(consignor.id);
    const ids = [...new Set(Array.isArray(entry.itemIds) ? entry.itemIds : [])];
    const chosen = ids.map((id) => rows.find((row) => row.itemId === id && row.consignorId === consignor.id));
    if (!chosen.length || chosen.some((row) => row?.key !== 'ready')) {
      throw problem(`Something changed for ${consignor.firstName} ${consignor.lastName}. Refresh the list and try again.`);
    }
    const total = cents(chosen.reduce((sum, row) => sum + row.amount, 0));
    if (total !== cents(Number(entry.total)) || total <= 0) throw problem('An amount changed. Refresh the list and try again.');
    const email = String(consignor.sellerApplication?.payoutEmail || '').trim();
    if (needEmail && (!isEmail(email) || email !== entry.email)) {
      throw problem(`Check the PayPal email for ${consignor.firstName} ${consignor.lastName}.`);
    }
    return { consignor, email, total, items: chosen.map((row) => ({ id: row.itemId, amount: row.amount })) };
  });
}

export function isEmail(value) {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(String(value || '')) && String(value).length <= 127;
}
