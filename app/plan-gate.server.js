// Which plan each page needs, checked on the server so a page the store's
// plan doesn't include can't be opened or used from any menu.
import { activePlanCached, planAllows } from './billing.server.js';

export const PAGE_PLAN = {
  storeMenu: { feature: 'shopify', plan: 'Growth', title: 'Store menu' },
  social: { feature: 'shopify', plan: 'Growth', title: 'Social media' },
  approvals: { feature: 'marketplace', plan: 'Marketplace', title: 'Approve items' },
  sellerOrders: { feature: 'marketplace', plan: 'Marketplace', title: 'Seller orders' },
  offers: { feature: 'marketplace', plan: 'Marketplace', title: 'Offers' },
  questions: { feature: 'marketplace', plan: 'Marketplace', title: 'Questions' },
};

// null when the store's plan includes the page, otherwise what to show.
export async function pageLock(admin, shop, page) {
  const need = PAGE_PLAN[page];
  if (!need) return null;
  let plan = null;
  try {
    plan = await activePlanCached(admin, shop);
  } catch (error) {
    console.warn('Could not check the plan', error?.message);
  }
  return planAllows(plan, need.feature) ? null : { page, plan: need.plan, title: need.title };
}

export function lockedReply(lock) {
  const message = `${lock.title} comes with the ${lock.plan} plan.`;
  return { ok: false, locked: true, error: message, message };
}
