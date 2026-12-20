import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import { OfferError, allOffers, decideOffer } from '../offers.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';

// Every offer shoppers made. Online sellers answer offers on their own items
// from their seller page; the store answers in-store items here, and can
// answer any offer.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'offers');
  if (locked) return { locked };
  return { ...(await allOffers(admin, session.shop)), shop: session.shop };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const actionLock = await pageLock(admin, session.shop, 'offers');
  if (actionLock) return lockedReply(actionLock);
  const form = await request.formData();
  const accept = form.get('decision') === 'accept';
  try {
    const result = await decideOffer(admin, { offerId: form.get('offerId'), accept, by: 'store' }, session.shop);
    return {
      ok: true,
      message: !accept
        ? 'Offer declined.'
        : result.emailed
          ? 'Accepted. The buyer was emailed a checkout link, and the item is held for 48 hours.'
          : 'Accepted. The item is held for 48 hours, but the email did not send. Send the invoice from the draft order in Shopify.',
    };
  } catch (error) {
    if (error instanceof OfferError) return { ok: false, message: error.message };
    console.error('Offer decision', error);
    return { ok: false, message: `Could not save: ${error.message}` };
  }
};

const STATUS = {
  pending: { label: 'Waiting', tone: '#7a4b00', bg: '#fff4d6' },
  accepted: { label: 'Accepted', tone: '#14532d', bg: '#dcfce7' },
  declined: { label: 'Declined', tone: '#991b1b', bg: '#fee2e2' },
  closed: { label: 'Closed', tone: '#1f2937', bg: '#e5e7eb' },
};

function niceDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function draftLink(shop, id) {
  const number = String(id || '').split('/').pop();
  const store = String(shop || '').replace('.myshopify.com', '');
  return number && store ? `https://admin.shopify.com/store/${store}/draft_orders/${number}` : '';
}

function Row({ offer, money, shop }) {
  const fetcher = useFetcher();
  const status = STATUS[offer.status] || STATUS.closed;
  const busy = fetcher.state !== 'idle';
  const pct = offer.price ? Math.round((offer.amount / offer.price) * 100) : 0;
  const link = draftLink(shop, offer.draftOrderId);
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div style={{ display: 'flex', gap: 12, minWidth: 0 }}>
          {offer.photo && <img src={offer.photo} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />}
          <div style={{ minWidth: 0 }}>
            <h3>{offer.title || 'Item'}</h3>
            <p className="consignment-approval-meta">
              {offer.itemNumber}{offer.seller ? ` · ${offer.online ? 'Online seller' : 'In-store'} ${offer.seller}` : ''} · {niceDate(offer.createdAt)}
            </p>
          </div>
        </div>
        <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 6, color: status.tone, background: status.bg }}>
          {status.label}
        </span>
      </div>
      <p className="consignment-approval-meta">
        <strong>{money(offer.amount)}</strong> offered on {money(offer.price)} ({pct}%) by {offer.name || 'a shopper'}{offer.email ? ` · ${offer.email}` : ''}
      </p>
      {offer.note && <p className="consignment-approval-meta">“{offer.note}”</p>}
      {offer.status === 'pending' && offer.online && (
        <p className="consignment-approval-meta">The seller answers this from their seller page. You can answer it here too.</p>
      )}
      {fetcher.data?.message && (
        <p className="consignment-approval-meta" role="status" style={{ color: fetcher.data.ok ? '#14532d' : '#991b1b' }}>{fetcher.data.message}</p>
      )}
      <div className="consignment-approval-actions">
        {offer.status === 'pending' && (
          <fetcher.Form method="post" style={{ display: 'flex', gap: 8 }}>
            <input type="hidden" name="offerId" value={offer.id} />
            <button className="consignment-btn primary" type="submit" name="decision" value="accept" disabled={busy}>Accept</button>
            <button className="consignment-btn secondary" type="submit" name="decision" value="decline" disabled={busy}>Decline</button>
          </fetcher.Form>
        )}
        {link && <a className="consignment-btn secondary" href={link} target="_top">Open draft order</a>}
      </div>
    </article>
  );
}

function OffersRoutePage() {
  const navigate = useNavigate();
  const { offers, currencyCode, shop } = useLoaderData();
  const money = (value) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode || 'CAD' }).format(value || 0);
    } catch {
      return `$${Number(value || 0).toFixed(2)}`;
    }
  };
  const waiting = offers.filter((offer) => offer.status === 'pending');
  const rest = offers.filter((offer) => offer.status !== 'pending');
  return (
    <div className="consignment">
      <Header eyebrow="Shoppers" title="Offers" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        <p className="consignment-approval-meta" style={{ marginBottom: 14 }}>
          {waiting.length ? `${waiting.length} waiting for an answer.` : 'No offers waiting.'}
          {' '}Accepting holds the item for 48 hours and Shopify emails the buyer a checkout link at their price.
        </p>
        {[...waiting, ...rest].map((offer) => <Row key={offer.id} offer={offer} money={money} shop={shop} />)}
        {!offers.length && <p className="consignment-approval-meta">No offers yet.</p>}
      </div>
    </div>
  );
}

export default function OffersRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Shoppers" />;
  return <OffersRoutePage />;
}
