// When a sold item may be paid out.
//
// In-store consignors: as soon as it sells. Online sellers: once the buyer has
// it and the store's wait after delivery is over. Refunds, returns and shipments with no
// news are set aside for the store to look at, never paid by themselves.

// Days after shipping with no delivery news before the store should look.
export const STALE_DAYS = 21;

const day = (value) => String(value || '').slice(0, 10);

export function addDays(date, days) {
  const start = new Date(`${day(date)}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return '';
  start.setUTCDate(start.getUTCDate() + (Number(days) || 0));
  return start.toISOString().slice(0, 10);
}

const sameSku = (a, b) => Boolean(String(a || '').trim())
  && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase();

// What the item's Shopify order says about it. toDate turns Shopify's time
// into the store's own date. null: there is no order to read.
export function readDelivery(item, order, toDate = day) {
  if (!order) return null;
  const line = (order.lineItems?.nodes || []).find((entry) => sameSku(entry.sku, item.itemNumber));
  const fulfillment = (order.fulfillments || []).find((entry) => entry.status !== 'CANCELLED'
    && (entry.fulfillmentLineItems?.nodes || []).some((part) => sameSku(part.lineItem?.sku, item.itemNumber)));
  const returning = order.returnStatus && !['NO_RETURN', 'RETURN_FAILED'].includes(order.returnStatus);
  return {
    cancelled: Boolean(order.cancelledAt),
    refunded: Boolean(line) && Number(line.currentQuantity) === 0,
    partlyRefunded: Boolean(line) && Number(line.currentQuantity) > 0 && Number(line.currentQuantity) < Number(line.quantity),
    returning: Boolean(returning),
    shippedAt: fulfillment?.createdAt ? toDate(fulfillment.createdAt) : '',
    tracked: Boolean(fulfillment?.trackingInfo?.some((entry) => entry.number)),
    deliveredAt: fulfillment?.deliveredAt ? toDate(fulfillment.deliveredAt) : '',
    status: fulfillment?.displayStatus || '',
  };
}

// key: ready | waiting | look
export function payoutState(item, { online, delivery, returnDays = 30, today }) {
  const check = item.payoutCheck || {};
  const look = (reason, canMark = false) => ({ key: 'look', reason, canMark });
  const waiting = (reason, readyOn = '', canMark = false) => ({ key: 'waiting', reason, readyOn, canMark });
  const ready = (reason) => ({ key: 'ready', reason, canMark: false });

  if (check.hold) return look('You put this on hold');
  if (delivery?.cancelled) return look('The order was cancelled');
  if (delivery?.refunded) return look('The buyer was refunded');
  if (delivery?.partlyRefunded) return look('Part of this was refunded');
  if (delivery?.returning) return look('There is a return on this order');
  if (!online) return ready('Sold in the store');
  if (item.saleSource === 'POS') return ready('Sold in person');

  const deliveredAt = delivery?.deliveredAt || day(check.deliveredAt);
  if (deliveredAt) {
    const readyOn = addDays(deliveredAt, returnDays);
    if (!readyOn) return look('The delivery date is not clear', true);
    return today >= readyOn
      ? { ...ready('Delivered, wait is over'), deliveredAt }
      : { ...waiting('Delivered, waiting', readyOn), deliveredAt };
  }
  if (!delivery) return look(item.orderId ? 'Could not read the order' : 'No order to track', true);
  if (!delivery.shippedAt) return waiting('Not shipped yet');
  if (['FAILURE', 'NOT_DELIVERED'].includes(delivery.status)) return look('The carrier could not deliver it', true);
  if (delivery.status === 'DELIVERED') return look('Delivered, but the carrier gave no date', true);
  if (!delivery.tracked) return look('Shipped without a tracking number', true);
  if (today > addDays(delivery.shippedAt, STALE_DAYS)) return look(`No delivery news for ${STALE_DAYS} days`, true);
  return waiting('On its way', '', true);
}
