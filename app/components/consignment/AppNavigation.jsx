/* eslint-disable react/prop-types */
import {
  BadgeCheck,
  BadgeDollarSign,
  CalendarDays,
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
    { key: 'appointments', label: 'Appointments', icon: CalendarDays, route: '/app/appointments', hint: 'People who want to bring items in' },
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
    { key: 'storeMenu', label: 'Store menu', icon: Menu, route: '/app/settings/menu', hint: 'Categories in the ☰ menu on your store' },
    { key: 'social', label: 'Social media', icon: Megaphone, route: '/app/settings/social', hint: 'Posts about your items' },
    { key: 'plans', label: 'Plan', icon: BadgeDollarSign, route: '/app/settings/plans', hint: 'Your JustConsignIn plan' },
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
  return page.route || (key === 'dashboard' ? '/app' : key === 'approvals' ? '/app/approve' : `/app?view=${key}`);
}

// The original flow only. Approve, Seller orders, Offers, Questions, Store
// menu and the rest are in Shopify's side links (app/routes/app.jsx).
const TABS = ['dashboard', 'home', 'items', 'sales', 'payouts', 'reports'];
const TAB_LABELS = { dashboard: 'Dashboard', approvals: 'Approve', home: 'Consignors' };

export default function AppNavigation({ view, onNavigate, approvalsCount = 0, showApprovals = true }) {
  const routerNavigate = useNavigate();
  const go = onNavigate || ((key) => routerNavigate(navHref(key)));
  const tabs = TABS
    .filter((key) => showApprovals || (key !== 'approvals' && key !== 'sellerOrders'))
    .map((key) => navPage(key));

  return (
    <nav className="jc-nav" aria-label="JustConsignIn">
      <div className="jc-nav-top">
        <div className="jc-nav-brand">
          <span className="jc-nav-mark" aria-hidden="true">J</span>
          <span>Just<b>ConsignIn</b></span>
        </div>
        <div className="jc-nav-tabs">
          {tabs.map((page) => {
            const Icon = page.icon;
            const active = page.key === view;
            return (
              <button
                key={page.key}
                type="button"
                className={`jc-nav-tab ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => go(page.key)}
                ref={active ? (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                {TAB_LABELS[page.key] || page.label}
                {page.key === 'approvals' && approvalsCount > 0 && <span className="jc-nav-count" aria-label={`${approvalsCount} waiting`}>{approvalsCount}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
