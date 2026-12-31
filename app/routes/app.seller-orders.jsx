import { onStoreTime } from '../store-day.server';
import { useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import { buySellerLabel, getSellerOrders, setLabelCost } from '../seller-portal.server';
import { ensureOrderWebhook } from '../order-sync.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';
import '../styles/consignment-filter-bar.css';
import '../styles/consignment-seller-orders.css';
import { Grid3X3, List } from 'lucide-react';

// Seller orders: sold seller items, who has to ship them, by when, and the
// tracking once they're shipped. Late ones come first.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'sellerOrders');
  if (locked) return { locked };
  await ensureOrderWebhook(admin, session.shop);
  const data = await onStoreTime(admin, session.shop, () => getSellerOrders(admin));
  return { ...data, shop: session.shop };
};

// Buy a label for a seller, or save what Shopify charged for it.
export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const actionLock = await pageLock(admin, session.shop, 'sellerOrders');
  if (actionLock) return lockedReply(actionLock);
  const form = await request.formData();
  const intent = String(form.get('intent') || '');
  const handle = String(form.get('handle') || '');
  try {
    if (intent === 'buyLabel') {
      await onStoreTime(admin, session.shop, () => buySellerLabel(admin, handle));
      return { ok: true, handle, message: 'Label bought. The seller can print it from their page.' };
    }
    if (intent === 'labelCost') {
      await setLabelCost(admin, handle, form.get('cost'));
      return { ok: true, handle, message: "Saved. It comes off the seller's payout." };
    }
    return { ok: false, handle, error: 'Unknown action.' };
  } catch (error) {
    console.error('Seller orders action failed', error);
    return { ok: false, handle, error: error.message || 'Something went wrong.' };
  }
};

const STATUS = {
  late: { label: 'Late', cls: 'late' },
  to_ship: { label: 'To ship', cls: 'ship' },
  shipped: { label: 'Shipped', cls: 'done' },
  cancelled: { label: 'Cancelled', cls: 'grey' },
  unknown: { label: 'Check order', cls: 'grey' },
};

const FILTERS = [
  { key: 'to_ship', label: 'To ship', match: (row) => row.status === 'to_ship' || row.status === 'late' },
  { key: 'late', label: 'Late', match: (row) => row.status === 'late' },
  { key: 'shipped', label: 'Shipped', match: (row) => row.status === 'shipped' },
  { key: 'all', label: 'All', match: () => true },
];

function niceDate(value) {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function orderLink(shop, orderId) {
  const id = String(orderId || '').split('/').pop();
  const store = String(shop || '').replace('.myshopify.com', '');
  return id && store ? `https://admin.shopify.com/store/${store}/orders/${id}` : '';
}

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? `$${number.toFixed(2)}` : '';
}

// Buy a label, or say why it can't be bought yet. Buying asks first,
// because it is a real charge on the store's Shopify bill.
function LabelActions({ row, onSeller }) {
  const fetcher = useFetcher();
  const [confirming, setConfirming] = useState(false);
  const [cost, setCost] = useState(row.labelCost ? String(row.labelCost) : '');
  const busy = fetcher.state !== 'idle';
  const result = fetcher.data?.handle === row.handle ? fetcher.data : null;
  const waiting = row.status === 'to_ship' || row.status === 'late';
  const sellerFirst = String(row.seller || '').replace(/^#\d+\s*/, '').split(' ')[0] || 'the seller';

  return (
    <div className="so-actions">
      {waiting && !row.labelId && row.labelProblem && (
        <p className="so-warn">
          Can't buy a label yet. {row.labelProblem.replace(/ Add (it|them) on their consignor page\.$/, '')}{' '}
          {row.consignorId && <button type="button" className="so-link" onClick={() => onSeller(row.consignorId)}>Fix it on {sellerFirst}'s page →</button>}
        </p>
      )}
      {waiting && !row.labelId && !row.labelProblem && !confirming && (
        <div className="so-row">
          <button type="button" className="consignment-btn" onClick={() => setConfirming(true)}>Buy label</button>
          {row.labelVoided && <span className="so-muted">The last label was voided.</span>}
        </div>
      )}
      {waiting && !row.labelId && !row.labelProblem && confirming && (
        <fetcher.Form method="post" className="so-confirm" onSubmit={() => setConfirming(false)}>
          <input type="hidden" name="intent" value="buyLabel" />
          <input type="hidden" name="handle" value={row.handle} />
          <p>This buys a real shipping label at your Shopify Shipping rates, charged to your Shopify bill. It ships from {sellerFirst}'s address to the buyer.</p>
          <div className="so-row">
            <button className="consignment-btn" type="submit" disabled={busy}>{busy ? 'Buying…' : 'Yes, buy label'}</button>
            <button className="consignment-btn secondary" type="button" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </fetcher.Form>
      )}
      {row.labelId && (
        <div className="so-label">
          <span>
            Label bought {niceDate(row.labelBoughtAt || row.shippedAt)}.
            {row.labelUrl && <>{' '}<a href={row.labelUrl} target="_blank" rel="noreferrer">Print it</a>.</>}
            {' '}The seller can print it from their page too.
          </span>
          {row.labelPaidBy === 'seller' && (
            <fetcher.Form method="post" className="so-row">
              <input type="hidden" name="intent" value="labelCost" />
              <input type="hidden" name="handle" value={row.handle} />
              <label htmlFor={`cost-${row.handle}`} className="so-muted">Label cost ($)</label>
              <input id={`cost-${row.handle}`} name="cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} className="so-cost" />
              <button className="consignment-btn secondary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <span className="so-muted">{row.labelCost ? `${money(row.labelCost)} comes off the seller's payout.` : "Type what Shopify charged. It comes off the seller's payout."}</span>
            </fetcher.Form>
          )}
        </div>
      )}
      {row.status === 'shipped' && (
        <p className="so-muted">
          Shipped {niceDate(row.shippedAt)}{row.carrier ? ` with ${row.carrier}` : ''}
          {row.tracking && <>{' · '}{row.trackingUrl ? <a href={row.trackingUrl} target="_blank" rel="noreferrer">Tracking {row.tracking}</a> : `Tracking ${row.tracking}`}</>}
        </p>
      )}
      {result?.error && <p className="so-error">{result.error}</p>}
      {result?.ok && <p className="so-ok">{result.message}</p>}
    </div>
  );
}

function Chip({ status }) {
  const tone = STATUS[status] || STATUS.unknown;
  return <span className={`so-chip ${tone.cls}`}>{tone.label}</span>;
}

function SellerName({ row, onSeller }) {
  if (!row.seller) return <span>Seller not found</span>;
  return row.consignorId
    ? <button type="button" className="so-link" onClick={() => onSeller(row.consignorId)}>Seller {row.seller}</button>
    : <span>Seller {row.seller}</span>;
}

function ItemRow({ row, onSeller }) {
  return (
    <div className="so-item">
      {row.photo ? <img src={row.photo} alt="" className="so-photo" /> : <div className="so-photo" />}
      <div className="so-main">
        <div className="so-title-line">
          <strong>{row.title}</strong>
          <Chip status={row.status} />
        </div>
        <p className="so-muted">
          {row.itemNumber} · <SellerName row={row} onSeller={onSeller} />
          {money(row.salePrice) ? ` · ${money(row.salePrice)}` : ''}
          {(row.status === 'to_ship' || row.status === 'late') && row.shipBy ? ` · ${row.status === 'late' ? 'Was due' : 'Ship by'} ${niceDate(row.shipBy)}` : ''}
        </p>
        <LabelActions row={row} onSeller={onSeller} />
      </div>
    </div>
  );
}

function OrderGroup({ order, shop, onSeller }) {
  const href = orderLink(shop, order.orderId);
  return (
    <article className="so-order">
      <header className="so-order-head">
        <div>
          <strong>{order.orderName ? `Order ${order.orderName}` : 'Order'}</strong>
          {order.dateSold ? <span className="so-muted"> · Sold {niceDate(order.dateSold)}</span> : null}
          <span className="so-muted"> · {order.rows.length} {order.rows.length === 1 ? 'item' : 'items'}</span>
        </div>
        {href && <a href={href} target="_top" className="so-open">Open in Shopify →</a>}
      </header>
      {order.rows.map((row) => <ItemRow key={row.handle} row={row} onSeller={onSeller} />)}
    </article>
  );
}

function GridCard({ row, shop, onSeller }) {
  const href = orderLink(shop, row.orderId);
  return (
    <article className="so-card">
      {row.photo ? <img src={row.photo} alt="" className="so-card-photo" /> : <div className="so-card-photo" />}
      <div className="so-card-body">
        <div className="so-title-line"><Chip status={row.status} />{row.orderName && (href ? <a href={href} target="_top" className="so-open">{row.orderName}</a> : <span className="so-muted">{row.orderName}</span>)}</div>
        <strong className="so-card-title">{row.title}</strong>
        <p className="so-muted">{row.itemNumber} · <SellerName row={row} onSeller={onSeller} /></p>
        {(row.status === 'to_ship' || row.status === 'late') && row.shipBy && <p className="so-muted">{row.status === 'late' ? 'Was due' : 'Ship by'} {niceDate(row.shipBy)}</p>}
        <LabelActions row={row} onSeller={onSeller} />
      </div>
    </article>
  );
}

function groupByOrder(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = row.orderId || row.handle;
    if (!groups.has(key)) groups.set(key, { orderId: row.orderId, orderName: row.orderName, dateSold: row.dateSold, rows: [] });
    groups.get(key).rows.push(row);
  });
  return [...groups.values()];
}

function SellerOrdersRoutePage() {
  const navigate = useNavigate();
  const { rows, addressAllowed, shop } = useLoaderData();
  const [filter, setFilter] = useState('to_ship');
  const [viewMode, setViewMode] = useState('orders');
  const counts = Object.fromEntries(FILTERS.map((entry) => [entry.key, rows.filter(entry.match).length]));
  const shown = rows.filter(FILTERS.find((entry) => entry.key === filter).match);
  const openSeller = (consignorId) => navigate(`/app?view=consignors&consignor=${encodeURIComponent(consignorId)}`);

  return (
    <div className="consignment">
      <Header eyebrow="Sellers" title="Seller orders" onBack={() => navigate('/app')} />
      <div className="consignment-body so-page">
        {!addressAllowed && (
          <p className="so-note">Sellers can't see buyer addresses yet. Shopify has to allow the app to read order addresses.</p>
        )}
        <div className="so-stats">
          {FILTERS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`so-stat${filter === entry.key ? ' on' : ''}${entry.key === 'late' && counts.late ? ' late' : ''}`}
              onClick={() => setFilter(entry.key)}
              aria-pressed={filter === entry.key}
            >
              <b>{counts[entry.key]}</b>
              <span>{entry.label}</span>
            </button>
          ))}
        </div>
        <div className="so-toolbar">
          <span className="so-muted">Buy a label for the seller here, or the seller ships and types in the tracking. Shopify emails the buyer either way.</span>
          <div className="consignment-view-toggle consignment-finder-toggle" aria-label="Choose view">
            <button type="button" className={viewMode === 'orders' ? 'active' : ''} aria-pressed={viewMode === 'orders'} onClick={() => setViewMode('orders')}><List size={16} /> By order</button>
            <button type="button" className={viewMode === 'grid' ? 'active' : ''} aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}><Grid3X3 size={16} /> Grid</button>
          </div>
        </div>
        {!rows.length && <p className="so-empty">No seller items have sold yet.</p>}
        {rows.length > 0 && !shown.length && <p className="so-empty">Nothing here.</p>}
        {viewMode === 'orders'
          ? groupByOrder(shown).map((order) => <OrderGroup key={order.orderId || order.rows[0].handle} order={order} shop={shop} onSeller={openSeller} />)
          : <div className="so-grid">{shown.map((row) => <GridCard key={row.handle} row={row} shop={shop} onSeller={openSeller} />)}</div>}
      </div>
    </div>
  );
}

export default function SellerOrdersRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Sellers" />;
  return <SellerOrdersRoutePage />;
}
