/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control */
import {
  BadgeCheck,
  HandCoins,
  LayoutDashboard,
  Menu,
  MessageCircleQuestion,
  PackageSearch,
  Truck,
  ReceiptText,
  Tag,
  TrendingUp,
  Users,
  WalletCards,
} from 'lucide-react';
import '../../styles/consignment-approvals.css';

export default function AppNavigation({ view, onNavigate, approvalsCount = 0, showApprovals = false }) {
  const entries = [
    ['dashboard', 'Dashboard', LayoutDashboard],
    ...(showApprovals ? [
      ['approvals', 'Approve', BadgeCheck],
      ['sellerOrders', 'Seller orders', Truck],
    ] : []),
    ['offers', 'Offers', HandCoins],
    ['questions', 'Questions', MessageCircleQuestion],
    ['storeMenu', 'Store menu', Menu],
    ['home', 'Consignors', Users],
    ['items', 'Items', PackageSearch],
    ['sales', 'Sales', ReceiptText],
    ['payouts', 'Payouts', WalletCards],
    ['reports', 'Reports', TrendingUp],
  ];
  return (
    <nav className="consignment-main-nav" aria-label="Consignment manager">
      <div className="consignment-brand">
        <span className="consignment-brand-mark">
          <Tag size={18} />
        </span>
        JustConsignIn
      </div>
      {entries.map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          className={`consignment-nav-button ${view === key ? 'active' : ''}`}
          onClick={() => onNavigate(key)}
          ref={view === key ? (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) : undefined}
        >
          <Icon size={17} />
          {label}
          {key === 'approvals' && approvalsCount > 0 && (
            <span className="consignment-nav-count" aria-label={`${approvalsCount} waiting`}>
              {approvalsCount}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
