// Keeps sales flowing into the app.
//
// 1. ensureOrderWebhook: makes sure the store sends this app the "order paid"
//    webhook. App-level webhooks come from shopify.app.toml on deploy; this
//    also registers it on the store directly, so it works however the app
//    version was released.
// 2. catchUpSales: finds paid orders from the last 60 days that contain an
//    unsold consignment item and records them, in case a webhook was missed
//    (for example while the server was asleep).

import { recordSoldItem } from './order-sales.server.js';

const checkedShops = new Set();

const SUBSCRIPTIONS_QUERY = `#graphql
  query OrderPaidSubscriptions {
    webhookSubscriptions(first: 50, topics: [ORDERS_PAID]) { nodes { id uri } }
  }
`;

const CREATE_SUBSCRIPTION = `#graphql
  mutation SubscribeOrderPaid($uri: String!) {
    webhookSubscriptionCreate(topic: ORDERS_PAID, webhookSubscription: { uri: $uri }) {
      webhookSubscription { id uri }
      userErrors { field message }
    }
  }
`;

const PAID_ORDERS_QUERY = `#graphql
  query PaidOrdersForCatchUp($query: String!) {
    shop { ianaTimezone }
    orders(first: 100, sortKey: PROCESSED_AT, reverse: true, query: $query) {
      nodes {
        id
        name
        processedAt
        createdAt
        sourceName
        cancelledAt
        lineItems(first: 50) {
          nodes {
            sku
            quantity
            originalUnitPriceSet { shopMoney { amount } }
            totalDiscountSet { shopMoney { amount } }
            product { id }
          }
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

export function orderWebhookUri(appUrl = process.env.SHOPIFY_APP_URL) {
  const base = String(appUrl || '').replace(/\/+$/, '');
  return base ? `${base}/webhooks/orders/paid` : '';
}

export async function ensureOrderWebhook(admin, shop, appUrl) {
  const uri = orderWebhookUri(appUrl);
  if (!uri || checkedShops.has(shop)) return { ok: true, skipped: true };
  try {
    const data = await run(admin, SUBSCRIPTIONS_QUERY);
    const existing = (data.webhookSubscriptions?.nodes || []).some((node) => node.uri === uri);
    if (!existing) {
      const created = await run(admin, CREATE_SUBSCRIPTION, { uri });
      const errors = created.webhookSubscriptionCreate?.userErrors || [];
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
      console.log(`Registered orders/paid webhook for ${shop}`);
    }
    checkedShops.add(shop);
    return { ok: true, created: !existing };
  } catch (error) {
    console.error(`Could not register orders/paid webhook for ${shop}`, error);
    return { ok: false, error: error.message };
  }
}

// GraphQL order -> the shape the orders/paid webhook sends.
export function webhookShape(order, timeZone = '') {
  return {
    admin_graphql_api_id: order.id,
    name: order.name,
    processed_at: order.processedAt,
    time_zone: timeZone,
    created_at: order.createdAt,
    source_name: order.sourceName,
    line_items: (order.lineItems?.nodes || []).map((line) => ({
      sku: line.sku,
      quantity: line.quantity,
      price: line.originalUnitPriceSet?.shopMoney?.amount,
      total_discount: line.totalDiscountSet?.shopMoney?.amount,
      product_id: String(line.product?.id || '').split('/').pop() || null,
    })),
  };
}

// items: consignment items as the app maps them ({ itemNumber, status, orderId, dateSold }).
// Returns how many sales were recorded.
export async function catchUpSales(admin, items) {
  const waiting = new Set(items
    .filter((item) => item.itemNumber && item.status !== 'Sold' && !item.orderId && !item.dateSold)
    .map((item) => String(item.itemNumber).trim().toLowerCase()));
  if (!waiting.size) return 0;

  let orders = [];
  let timeZone = '';
  try {
    const data = await run(admin, PAID_ORDERS_QUERY, { query: 'financial_status:paid' });
    orders = data.orders?.nodes || [];
    timeZone = data.shop?.ianaTimezone || '';
  } catch (error) {
    console.error('Could not read paid orders for catch-up', error);
    return 0;
  }

  let recorded = 0;
  for (const order of orders) {
    if (order.cancelledAt) continue;
    const payload = webhookShape(order, timeZone);
    for (const line of payload.line_items) {
      const sku = String(line.sku || '').trim().toLowerCase();
      if (!sku || !waiting.has(sku)) continue;
      try {
        const result = await recordSoldItem(admin, payload, line);
        if (result.status === 'sold') {
          recorded += 1;
          waiting.delete(sku);
        }
      } catch (error) {
        console.error(`Could not record missed sale ${sku} on ${order.name}`, error);
      }
    }
  }
  return recorded;
}
