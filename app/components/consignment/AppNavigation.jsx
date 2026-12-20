/* eslint-disable react/prop-types */
import {
  BadgeCheck,
  BadgeDollarSign,
  HandCoins,
  LayoutDashboard,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  PackageSearch,
  ReceiptText,
  Settings,
  Store,
  TrendingUp,
  Truck,
  Users,
  WalletCards,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import '../../styles/consignment-approvals.css';
import '../../styles/jc-brand.css';

// Every screen of the app, in five groups, so it is clear where things are.
// A page with a `route` has its own address; the rest are screens of the
// main app page, opened with /app?view=<key>.
export const NAV_GROUPS = [
  { key: 'home', label: 'Home', icon: LayoutDashboard, pages: [
    { key: 'dashboard', label: 'Overview', icon: LayoutDashboard, hint: 'Sales, stock and money owed at a glance' },
  ] },
  { key: 'sellers', label: 'Sellers', icon: BadgeCheck, pages: [
    { key: 'approvals', label: 'Approve items', icon: BadgeCheck, hint: 'Items online sellers posted, waiting for you' },
    { key: 'sellerOrders', label: 'Seller orders', icon: Truck, route: '/app/seller-orders', hint: 'Orders sellers ship themselves' },
    { key: 'offers', label: 'Offers', icon: HandCoins, route: '/app/offers', hint: 'Price offers from shoppers' },
    { key: 'questions', label: 'Questions', icon: MessageCircleQuestion, route: '/app/questions', hint: 'Questions shoppers asked about items' },
  ] },
  { key: 'stock', label: 'Stock', icon: PackageSearch, pages: [
    { key: 'items', label: 'Items', icon: PackageSearch, hint: 'Every item, in store and online' },
    { key: 'home', label: 'Consignors', icon: Users, hint: 'The people whose items you sell' },
  ] },
  { key: 'money', label: 'Money', icon: WalletCards, pages: [
    { key: 'sales', label: 'Sales', icon: ReceiptText, hint: 'What sold, when and for how much' },
    { key: 'payouts', label: 'Payouts', icon: WalletCards, hint: 'What you owe consignors, and paying them' },
    { key: 'reports', label: 'Reports', icon: TrendingUp, hint: 'Totals over time' },
  ] },
  { key: 'store', label: 'Store', icon: Store, pages: [
    { key: 'storeMenu', label: 'Store menu', icon: Menu, route: '/app/menu', hint: 'Categories in the ☰ menu on your store' },
    { key: 'social', label: 'Social media', icon: Megaphone, route: '/app/social', hint: 'Posts about your items' },
    { key: 'plans', label: 'Plan', icon: BadgeDollarSign, route: '/app/plans', hint: 'Your JustConsignIn plan' },
    { key: 'settings', label: 'Settings', icon: Settings, route: '/app/settings', hint: 'Commission, locations and the seller program' },
  ] },
];

const ALL_PAGES = NAV_GROUPS.flatMap((group) => group.pages.map((page) => ({ ...page, group: group.key })));

export function navPage(key) {
  return ALL_PAGES.find((page) => page.key === key) || null;
}

// Where a page lives: its own route, or a screen of the main app page.
export function navHref(key) {
  const page = navPage(key);
  if (!page) return '/app';
  return page.route || (key === 'dashboard' ? '/app' : `/app?view=${key}`);
}

export default function AppNavigation({ view, onNavigate, approvalsCount = 0, showApprovals = true }) {
  const routerNavigate = useNavigate();
  const go = onNavigate || ((key) => routerNavigate(navHref(key)));
  const current = navPage(view);
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    pages: group.pages.filter((page) => showApprovals || page.key !== 'approvals'),
  }));
  const activeGroup = groups.find((group) => group.key === current?.group) || groups[0];
  const waiting = (group) => (group.key === 'sellers' ? approvalsCount : 0);

  return (
    <nav className="jc-nav" aria-label="JustConsignIn">
      <div className="jc-nav-top">
        <div className="jc-nav-brand">
          <span className="jc-nav-mark" aria-hidden="true">J</span>
          <span>Just<b>ConsignIn</b></span>
        </div>
        <div className="jc-nav-groups" role="tablist">
          {groups.map((group) => {
            const Icon = group.icon;
            const active = group.key === activeGroup.key;
            return (
              <button
                key={group.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`jc-nav-group ${active ? 'active' : ''}`}
                onClick={() => go(group.pages[0].key)}
              >
                <Icon size={16} aria-hidden="true" />
                {group.label}
                {waiting(group) > 0 && <span className="jc-nav-count" aria-label={`${waiting(group)} waiting`}>{waiting(group)}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {activeGroup.pages.length > 1 && (
        <div className="jc-nav-pages">
          {activeGroup.pages.map((page) => {
            const Icon = page.icon;
            const active = page.key === current?.key;
            return (
              <button
                key={page.key}
                type="button"
                className={`jc-nav-page ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={page.hint}
                onClick={() => go(page.key)}
              >
                <Icon size={15} aria-hidden="true" />
                {page.label}
                {page.key === 'approvals' && approvalsCount > 0 && <span className="jc-nav-count">{approvalsCount}</span>}
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
}
