import { useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { Grid3X3, List } from 'lucide-react';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import { OfferError, allOffers, decideOffer } from '../offers.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';
import '../styles/consignment-filter-bar.css';
import '../styles/consignment-seller-orders.css';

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
  pending: { label: 'Waiting', cls: 'ship' },
  accepted: { label: 'Accepted', cls: 'done' },
  declined: { label: 'Declined', cls: 'late' },
  closed: { label: 'Closed', cls: 'grey' },
};

const FILTERS = [
  { key: 'pending', label: 'Waiting', match: (offer) => offer.status === 'pending' },
  { key: 'accepted', label: 'Accepted', match: (offer) => offer.status === 'accepted' },
  { key: 'declined', label: 'Declined or closed', match: (offer) => offer.status === 'declined' || offer.status === 'closed' },
  { key: 'all', label: 'All', match: () => true },
];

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

// Who answers: in-store items are the store's; online sellers answer their
// own from their seller page, and the store can answer for them.
function whoDecides(offer) {
  if (offer.online) return `${offer.seller || 'The seller'} (online seller) can answer from their seller page, or you can answer here.`;
  if (offer.ownProduct) return 'Your own product, so you answer it.';
  return 'In-store item, so you answer it.';
}

function OfferCard({ offer, money, shop, grid }) {
  const fetcher = useFetcher();
  const [confirming, setConfirming] = useState(false);
  const status = STATUS[offer.status] || STATUS.closed;
  const busy = fetcher.state !== 'idle';
  const pct = offer.price ? Math.round((offer.amount / offer.price) * 100) : 0;
  const link = draftLink(shop, offer.draftOrderId);
  const result = fetcher.data;

  return (
    <article className={grid ? 'so-card' : 'offer-card'}>
      {offer.photo ? <img src={offer.photo} alt="" className={grid ? 'so-card-photo' : 'so-photo'} /> : <div className={grid ? 'so-card-photo' : 'so-photo'} />}
      <div className={grid ? 'so-card-body' : 'so-main'}>
        <div className="so-title-line">
          <strong className="so-card-title">{offer.title || 'Item'}</strong>
          <span className={`so-chip ${status.cls}`}>{status.label}</span>
        </div>
        <p className="so-muted">
          {offer.ownProduct ? 'Your own product' : offer.itemNumber}{offer.seller ? ` · ${offer.online ? 'Online seller' : 'In-store'} ${offer.seller}` : ''} · {niceDate(offer.createdAt)}
        </p>
        <div className="offer-price">
          <b>{money(offer.amount)}</b>
          <span>offered on {money(offer.price)} · {pct}%</span>
        </div>
        <p className="so-muted">From {offer.name || 'a shopper'}{offer.email ? ` · ${offer.email}` : ''}</p>
        {offer.note && <p className="offer-note">“{offer.note}”</p>}
        {offer.status === 'pending' && <p className="so-muted offer-who">{whoDecides(offer)}</p>}

        {offer.status === 'pending' && !confirming && (
          <fetcher.Form method="post" className="so-row">
            <input type="hidden" name="offerId" value={offer.id} />
            <button className="consignment-btn" type="button" disabled={busy} onClick={() => setConfirming(true)}>Accept</button>
            <button className="consignment-btn secondary" type="submit" name="decision" value="decline" disabled={busy}>{busy ? 'Saving…' : 'Decline'}</button>
          </fetcher.Form>
        )}
        {offer.status === 'pending' && confirming && (
          <fetcher.Form method="post" className="so-confirm" onSubmit={() => setConfirming(false)}>
            <input type="hidden" name="offerId" value={offer.id} />
            <p>The item is held for 48 hours, and Shopify emails {offer.name ? offer.name.split(' ')[0] : 'the buyer'} a checkout link at {money(offer.amount)}.</p>
            <div className="so-row">
              <button className="consignment-btn" type="submit" name="decision" value="accept" disabled={busy}>{busy ? 'Accepting…' : `Yes, accept ${money(offer.amount)}`}</button>
              <button className="consignment-btn secondary" type="button" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </fetcher.Form>
        )}
        {link && <div className="so-row"><a className="consignment-btn secondary" href={link} target="_top">Open draft order</a></div>}
        {result?.message && <p className={result.ok ? 'so-ok' : 'so-error'} role="status">{result.message}</p>}
      </div>
    </article>
  );
}

function OffersRoutePage() {
  const navigate = useNavigate();
  const { offers, currencyCode, shop } = useLoaderData();
  const [filter, setFilter] = useState('pending');
  const [viewMode, setViewMode] = useState('list');
  const money = (value) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode || 'CAD' }).format(value || 0);
    } catch {
      return `$${Number(value || 0).toFixed(2)}`;
    }
  };
  const counts = Object.fromEntries(FILTERS.map((entry) => [entry.key, offers.filter(entry.match).length]));
  const shown = offers.filter(FILTERS.find((entry) => entry.key === filter).match);

  return (
    <div className="consignment">
      <Header eyebrow="Shoppers" title="Offers" onBack={() => navigate('/app')} />
      <div className="consignment-body so-page">
        <div className="so-stats">
          {FILTERS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`so-stat${filter === entry.key ? ' on' : ''}`}
              onClick={() => setFilter(entry.key)}
              aria-pressed={filter === entry.key}
            >
              <b>{counts[entry.key]}</b>
              <span>{entry.label}</span>
            </button>
          ))}
        </div>
        <div className="so-toolbar">
          <span className="so-muted">You answer offers on your own products and in-store items. Online sellers answer their own, and you can answer for them.</span>
          <div className="consignment-view-toggle consignment-finder-toggle" aria-label="Choose view">
            <button type="button" className={viewMode === 'list' ? 'active' : ''} aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={16} /> List</button>
            <button type="button" className={viewMode === 'grid' ? 'active' : ''} aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}><Grid3X3 size={16} /> Grid</button>
          </div>
        </div>
        {!offers.length && <p className="so-empty">No offers yet.</p>}
        {offers.length > 0 && !shown.length && <p className="so-empty">Nothing here.</p>}
        {viewMode === 'list'
          ? <div className="offer-list">{shown.map((offer) => <OfferCard key={offer.id} offer={offer} money={money} shop={shop} />)}</div>
          : <div className="so-grid">{shown.map((offer) => <OfferCard key={offer.id} offer={offer} money={money} shop={shop} grid />)}</div>}
      </div>
    </div>
  );
}

export default function OffersRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Shoppers" />;
  return <OffersRoutePage />;
}
