// What a consignor earns on one sold item: their share of the sale price,
// less the shipping label the store bought for them when the store has the
// seller pay for labels. (When the buyer pays shipping at checkout, the label
// comes out of that instead.) Shared by the admin screens and the server so
// every total agrees.

export function labelCostOf(item) {
  if (item?.labelCost != null) {
    const saved = Number(item.labelCost);
    return Number.isFinite(saved) && saved > 0 ? Math.round(saved * 100) / 100 : 0;
  }
  const shipment = item?.details?.shipment;
  if (shipment?.labelPaidBy !== 'seller') return 0;
  const raw = shipment.labelCost ?? 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
}

export function itemEarnings(item, fallbackPct = 0) {
  const price = Number(item?.salePrice ?? item?.price ?? 0) || 0;
  const pct = Number(item?.commissionPct ?? fallbackPct ?? 0) || 0;
  return Math.round(((price * pct) / 100 - labelCostOf(item)) * 100) / 100;
}
