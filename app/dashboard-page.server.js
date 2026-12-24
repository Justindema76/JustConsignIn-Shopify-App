// The page behind "My dashboard" on the store: online selling, items at the
// store, or both as tabs, depending on who is signed in.

import { hasMarketplace } from './billing.server';
import { loginRoles } from './consignor-portal.server';
import { CONSIGNOR_PAGE_LIQUID } from './consignor-page.liquid.server';
import { dashboardTabs, pickDashboard } from './lib/dashboardPage.js';
import { SELLER_PAGE_LIQUID } from './seller-page.liquid.server';

export async function dashboardPage(admin, shop, params, asked = params.get('view') || '') {
  let roles = {};
  try {
    if (admin) roles = await loginRoles(admin, params.get('logged_in_customer_id'), await hasMarketplace(admin, shop));
  } catch (error) {
    // Still show a page: the one asked for, or selling online as before.
    console.error('Could not check who is signed in', error);
    roles = { sellingOpen: true };
  }
  const { page, tabs } = pickDashboard({ asked, ...roles });
  return (tabs ? dashboardTabs(page, roles.seller) : '')
    + (page === 'store' ? CONSIGNOR_PAGE_LIQUID : SELLER_PAGE_LIQUID);
}
