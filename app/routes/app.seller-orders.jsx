import { useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import Header from '../components/consignment/Header';
import { getSellerOrders } from '../seller-portal.server';
import { ensureOrderWebhook } from '../order-sync.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';

// Seller orders: sold seller items, who has to ship them, by when, and the
// tracking once they're shipped. Late ones come first.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  await ensureOrderWebhook(admin, session.shop);
  const data = await getSellerOrders(admin);
  return { ...data, shop: session.shop };
};

const STATUS = {
  late: { label: 'Late', tone: '#991b1b', bg: '#fee2e2' },
  to_ship: { label: 'To ship', tone: '#7a4b00', bg: '#fff4d6' },
  shipped: { label: 'Shipped', tone: '#14532d', bg: '#dcfce7' },
  cancelled: { label: 'Cancelled', tone: '#1f2937', bg: '#e5e7eb' },
  unknown: { label: 'Check order', tone: '#1f2937', bg: '#e5e7eb' },
};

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

function Row({ row, shop }) {
  const status = STATUS[row.status] || STATUS.unknown;
  const href = orderLink(shop, row.orderId);
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div style={{ display: 'flex', gap: 12, minWidth: 0 }}>
          {row.photo && <img src={row.photo} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />}
          <div style={{ minWidth: 0 }}>
            <h3>{row.title}</h3>
            <p className="consignment-approval-meta">
              {row.itemNumber} · Seller {row.seller}
              {row.orderName ? ` · Order ${row.orderName}` : ''}
              {row.dateSold ? ` · Sold ${niceDate(row.dateSold)}` : ''}
            </p>
          </div>
        </div>
        <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 6, color: status.tone, background: status.bg }}>
          {status.label}
        </span>
      </div>
      {(row.status === 'to_ship' || row.status === 'late') && (
        <p className="consignment-approval-meta">
          {row.status === 'late' ? 'Was due' : 'Ship by'} {niceDate(row.shipBy)}.
          {' '}Seller contact: {[row.sellerEmail, row.sellerPhone].filter(Boolean).join(' · ') || 'none on file'}
        </p>
      )}
      {row.status === 'shipped' && (
        <p className="consignment-approval-meta">
          Shipped {niceDate(row.shippedAt)}{row.carrier ? ` with ${row.carrier}` : ''}
          {row.tracking && (
            <>
              {' · '}
              {row.trackingUrl
                ? <a href={row.trackingUrl} target="_blank" rel="noreferrer">Tracking {row.tracking}</a>
                : `Tracking ${row.tracking}`}
            </>
          )}
        </p>
      )}
      {href && (
        <div className="consignment-approval-actions">
          <a className="consignment-btn secondary" href={href} target="_top">Open order in Shopify</a>
        </div>
      )}
    </article>
  );
}

export default function SellerOrdersRoute() {
  const navigate = useNavigate();
  const { rows, addressAllowed, shop } = useLoaderData();
  const waiting = rows.filter((row) => row.status === 'to_ship' || row.status === 'late');
  const late = rows.filter((row) => row.status === 'late').length;

  return (
    <div className="consignment">
      <Header eyebrow="Sellers" title="Seller orders" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        <p className="consignment-approval-meta" style={{ marginBottom: 14 }}>
          {waiting.length
            ? `${waiting.length} waiting for the seller to ship${late ? `, ${late} late` : ''}.`
            : 'Nothing waiting to ship.'}
          {' '}Sellers mark items shipped from their page, and Shopify emails the buyer the tracking.
        </p>
        {!addressAllowed && (
          <article className="consignment-card consignment-approval-card">
            <p className="consignment-approval-meta">
              Sellers can't see buyer addresses yet. The app needs Shopify's permission to read order addresses.
            </p>
          </article>
        )}
        {rows.length
          ? rows.map((row) => <Row key={row.handle} row={row} shop={shop} />)
          : <p className="consignment-approval-meta">No seller items have sold yet.</p>}
      </div>
    </div>
  );
}
