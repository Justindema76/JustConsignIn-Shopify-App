// @ts-check

// Seller items ship from the sellers, priced by the app ("Shipped by the
// sellers"). When a seller item is in the cart, the store's own shipping
// choices (Standard, Express, free shipping) are hidden for that shipment,
// so the buyer always pays the seller shipping price.

/**
 * @typedef {import("../generated/api").CartDeliveryOptionsTransformRunInput} CartDeliveryOptionsTransformRunInput
 * @typedef {import("../generated/api").CartDeliveryOptionsTransformRunResult} CartDeliveryOptionsTransformRunResult
 */

const SELLER_OPTION = 'Shipped by the sellers';

/**
 * @param {CartDeliveryOptionsTransformRunInput} input
 * @returns {CartDeliveryOptionsTransformRunResult}
 */
export function cartDeliveryOptionsTransformRun(input) {
  const operations = [];
  for (const group of input?.cart?.deliveryGroups || []) {
    const hasSellerItem = (group.cartLines || []).some(
      (line) => /** @type {any} */ (line.merchandise)?.product?.hasAnyTag,
    );
    if (!hasSellerItem) {
      // The store's own items: never offer the seller shipping price.
      for (const option of group.deliveryOptions || []) {
        if (option.title === SELLER_OPTION) {
          operations.push({ deliveryOptionHide: { deliveryOptionHandle: option.handle } });
        }
      }
      continue;
    }
    const options = group.deliveryOptions || [];
    // Never leave a buyer with no way to check out: only hide the others
    // when the seller option is there.
    if (!options.some((option) => option.title === SELLER_OPTION)) continue;
    for (const option of options) {
      if (option.title !== SELLER_OPTION) {
        operations.push({ deliveryOptionHide: { deliveryOptionHandle: option.handle } });
      }
    }
  }
  return { operations };
}
