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

// Seller orders: sold seller items, who has to ship them, by when, and the
// tracking once they're shipped. Late ones come first.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'sellerOrders');
  if (locked) return { locked };
  await ensureOrderWebhook(admin, session.shop);
  const data = await getSellerOrders(admin);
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
      await buySellerLabel(admin, handle);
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

function LabelBox({ row }) {
  const fetcher = useFetcher();
  const [cost, setCost] = useState(row.labelCost ? String(row.labelCost) : '');
  const busy = fetcher.state !== 'idle';
  const result = fetcher.data?.handle === row.handle ? fetcher.data : null;
  const waiting = row.status === 'to_ship' || row.status === 'late';

  if (!row.labelId && !waiting) return null;

  return (
    <div className="consignment-approval-meta" style={{ display: 'grid', gap: 8, marginTop: 8 }}>
      {!row.labelId && (
        <fetcher.Form method="post" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="hidden" name="intent" value="buyLabel" />
          <input type="hidden" name="handle" value={row.handle} />
          <button className="consignment-btn" type="submit" disabled={busy}>
            {busy ? 'Buying label…' : 'Buy shipping label'}
          </button>
          <span>
            {row.labelVoided ? 'The last label was voided in Shopify, so it can no longer be used. ' : ''}
            From the seller's address to the buyer, at your Shopify Shipping rates. Who pays for it is set in Settings, under Sell with us.
          </span>
        </fetcher.Form>
      )}
      {row.labelId && (
        <>
          <span>
            Label bought {niceDate(row.labelBoughtAt || row.shippedAt)}.
            {row.labelUrl && <>{' '}<a href={row.labelUrl} target="_blank" rel="noreferrer">Print or download it</a>.</>}
            {' '}The seller prints it from their page.
            {row.labelPaidBy === 'seller' ? '' : ' The buyer paid for shipping at checkout.'}
          </span>
          {row.labelPaidBy === 'seller' && (
            <fetcher.Form method="post" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="hidden" name="intent" value="labelCost" />
              <input type="hidden" name="handle" value={row.handle} />
              <label htmlFor={`cost-${row.handle}`}>Label cost ($)</label>
              <input
                id={`cost-${row.handle}`}
                name="cost"
                inputMode="decimal"
                value={cost}
                onChange={(event) => setCost(event.target.value)}
                style={{ width: 90, padding: '6px 8px', border: '1px solid var(--line)', borderRadius: 8 }}
              />
              <button className="consignment-btn secondary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <span>
                {row.labelCost
                  ? `$${Number(row.labelCost).toFixed(2)} comes off the seller's payout.`
                  : "Shopify doesn't tell the app the price. Type what it charged (it's on the order) and it comes off the seller's payout."}
              </span>
            </fetcher.Form>
          )}
        </>
      )}
      {result?.error && <span style={{ color: '#991b1b', fontWeight: 700 }}>{result.error}</span>}
      {result?.ok && <span style={{ color: '#14532d', fontWeight: 700 }}>{result.message}</span>}
    </div>
  );
}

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
      <LabelBox row={row} />
      {href && (
        <div className="consignment-approval-actions">
          <a className="consignment-btn secondary" href={href} target="_top">Open order in Shopify</a>
        </div>
      )}
    </article>
  );
}

function SellerOrdersRoutePage() {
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
          {' '}Buy a label for the seller here, or they ship on their own and type in the tracking. Either way Shopify emails the buyer the tracking.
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

export default function SellerOrdersRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Sellers" />;
  return <SellerOrdersRoutePage />;
}
