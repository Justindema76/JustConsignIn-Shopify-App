// Works out what the product page block shows for one product and shopper.

import { hasMarketplace } from './billing.server.js';
import { findSellerByCustomer, loadPortalForViewing } from './seller-portal.server.js';
import { buttonsFor, getStoreButtons, PRODUCT_OFFERS_FIELD, productKind, productSaysNoOffers } from './store-buttons.server.js';
import { publicQuestions } from './questions.server.js';
import { customerNumber, getWatchedIds, productGid } from './watchlist.server.js';

const PRODUCT = `#graphql
  query ButtonProduct($id: ID!) { product(id: $id) { id status totalInventory ${PRODUCT_OFFERS_FIELD} } }
`;

const OFF = { signedIn: false, offer: false, ask: false, watch: false, watching: false, askLabel: '', soldBy: '', questions: [] };

export async function productButtons(admin, { productId, customerId, shop }) {
  const id = productGid(productId);
  if (!id || !(await hasMarketplace(admin, shop))) return OFF;
  const shopper = customerNumber(customerId);
  const [portal, chosen, product, watched, questions] = await Promise.all([
    loadPortalForViewing(admin, shop),
    getStoreButtons(admin),
    admin.graphql(PRODUCT, { variables: { id } }).then((response) => response.json()).then((payload) => payload.data?.product || null),
    shopper ? getWatchedIds(admin, shopper, shop).catch(() => []) : [],
    publicQuestions(admin, id, shop).catch(() => []),
  ]);
  const item = portal.items.find((entry) => entry.productId === id) || null;
  const consignor = item ? portal.consignors.find((entry) => entry.id === item.consignorId) || null : null;
  const seller = shopper ? findSellerByCustomer(portal, shopper) : null;
  const kind = productKind(item, consignor);
  return {
    signedIn: Boolean(shopper),
    ...buttonsFor(chosen.settings, {
      kind,
      takesOffers: item?.details?.acceptOffers === true,
      offersOff: productSaysNoOffers(product),
      forSale: product?.status === 'ACTIVE' && Number(product.totalInventory || 0) > 0,
      isOwnItem: Boolean(seller && item && seller.id === item.consignorId),
    }),
    watching: watched.includes(id),
    // A consignor's name is private: only online sellers have a shop name.
    soldBy: kind === 'seller' ? consignor.details.sellerApplication?.shopName || '' : chosen.shopName,
    questions,
  };
}
