// What a consignor earns on one sold item: their share of the sale price,
// less the shipping label the store bought for them (online sellers only).
// Shared by the admin screens and the server so every total agrees.

export function labelCostOf(item) {
  const raw = item?.labelCost ?? item?.details?.shipment?.labelCost ?? 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
}

export function itemEarnings(item, fallbackPct = 0) {
  const price = Number(item?.salePrice ?? item?.price ?? 0) || 0;
  const pct = Number(item?.commissionPct ?? fallbackPct ?? 0) || 0;
  return Math.round(((price * pct) / 100 - labelCostOf(item)) * 100) / 100;
}
