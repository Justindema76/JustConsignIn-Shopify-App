// "My dashboard" on the store is one address, /apps/sell, for everyone. This
// decides what opens there: 'online' (selling online) or 'store' (items
// dropped off at the store), and whether both show as tabs.
export function pickDashboard({ asked = '', seller = false, consignor = false, sellingOpen = false }) {
  const page = asked === 'online' || asked === 'store'
    ? asked
    : seller || (!consignor && sellingOpen) ? 'online' : 'store';
  return { page, tabs: consignor && (seller || sellingOpen) };
}

// The two tabs above either page. Only fixed words go in here.
export function dashboardTabs(page, seller) {
  const tab = (key, href, label) => `<a href="${href}"${key === page ? ' class="on" aria-current="page"' : ''}>${label}</a>`;
  return `<style>
  .jci-tabs { display: flex; flex-wrap: wrap; gap: 8px; max-width: 1240px; margin: 0 auto; padding: 24px 20px 0; }
  .jci-tabs a { border: 1.5px solid #d9d3f3; border-radius: 999px; padding: 9px 18px; background: #fff; color: #14162b; font: 700 14px/1.3 Montserrat, sans-serif; text-decoration: none; }
  .jci-tabs a.on { background: #5b2fd6; border-color: #5b2fd6; color: #fff; }
</style>
<nav class="jci-tabs" aria-label="My dashboard">${tab('store', '/apps/sell/my-items', 'Items at the store')}${tab('online', '/apps/sell?view=online', seller ? 'My online shop' : 'Sell online')}</nav>
`;
}
