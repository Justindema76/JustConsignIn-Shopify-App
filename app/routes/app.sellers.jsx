import { useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import Header from '../components/consignment/Header';
import { getSellerDashboards } from '../seller-portal.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';

// Every seller's dashboard in one place: what they have live, waiting,
// sold and to ship, and what they're owed. The same numbers the seller
// sees on their own "Sell with us" page.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  return { ...(await getSellerDashboards(admin)), storeUrl: `https://${session.shop}` };
};

const STAGES = {
  waiting: { label: 'Waiting for you', tone: '#7a4b00', bg: '#fff4d6' },
  live: { label: 'Live', tone: '#14532d', bg: '#dcfce7' },
  sold: { label: 'Sold', tone: '#1e3a8a', bg: '#dbeafe' },
  paid: { label: 'Paid out', tone: '#1f2937', bg: '#e5e7eb' },
  declined: { label: 'Declined', tone: '#991b1b', bg: '#fee2e2' },
};
const STATUS = {
  approved: 'Approved',
  pending: 'Waiting for approval',
  declined: 'Declined',
  paused: 'Paused',
};

function money(value, currency) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'CAD' }).format(Number(value) || 0);
}

function Stat({ value, label }) {
  return (
    <div style={{ background: '#f3f4f6', borderRadius: 10, padding: '10px 12px', minWidth: 92 }}>
      <b style={{ display: 'block', fontSize: 18 }}>{value}</b>
      <span style={{ fontSize: 12, color: '#4b5563' }}>{label}</span>
    </div>
  );
}

function SellerCard({ seller, currency, storeUrl }) {
  const [open, setOpen] = useState(false);
  const t = seller.totals;
  const socials = [
    seller.instagram && { href: seller.instagram, text: 'Instagram' },
    seller.facebook && { href: seller.facebook, text: 'Facebook' },
  ].filter(Boolean);
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div style={{ minWidth: 0 }}>
          <h3>#{seller.number} {seller.name}</h3>
          <p className="consignment-approval-meta">
            {STATUS[seller.seller.status] || seller.seller.status}
            {' · '}{seller.seller.sellerShare}% to seller
            {seller.email ? ` · ${seller.email}` : ''}
            {seller.phone ? ` · ${seller.phone}` : ''}
          </p>
          {socials.length > 0 && (
            <p className="consignment-approval-meta">
              {socials.map((entry, index) => (
                <span key={entry.text}>
                  {index > 0 ? ' · ' : ''}
                  {/^https?:/i.test(entry.href)
                    ? <a href={entry.href} target="_blank" rel="noopener noreferrer nofollow">{entry.text}</a>
                    : `${entry.text}: ${entry.href}`}
                </span>
              ))}
            </p>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0' }}>
        <Stat value={t.live} label="Live" />
        <Stat value={t.waiting} label="Waiting for you" />
        <Stat value={t.sold} label="Sold" />
        <Stat value={t.toShip} label="To ship" />
        <Stat value={money(t.owed, currency)} label="Owed to seller" />
        <Stat value={money(t.paid, currency)} label="Paid out" />
      </div>
      {(seller.items.length > 0 || seller.seller.storePath) && (
        <div className="consignment-approval-actions">
          {seller.seller.storePath && (
            <a className="consignment-btn secondary" href={`${storeUrl}${seller.seller.storePath}`} target="_blank" rel="noreferrer">
              Open their shop page
            </a>
          )}
          {seller.items.length > 0 && <button type="button" className="consignment-btn secondary" onClick={() => setOpen(!open)}>
            {open ? 'Hide items' : `Show ${seller.items.length} item${seller.items.length === 1 ? '' : 's'}`}
          </button>}
        </div>
      )}
      {open && (
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          {seller.items.map((item) => {
            const stage = STAGES[item.stage] || { label: item.stage, tone: '#1f2937', bg: '#e5e7eb' };
            return (
              <div key={item.id} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid #e5e7eb', borderRadius: 10, padding: 8 }}>
                {item.photo
                  ? <img src={item.photo} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 6 }} />
                  : <div style={{ width: 48, height: 48, borderRadius: 6, background: '#f3f4f6' }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div className="consignment-approval-meta">
                    {item.itemNumber} · {money(item.salePrice ?? item.price, currency)}
                    {item.earnings != null ? ` · seller gets ${money(item.earnings, currency)}` : ''}
                    {item.shipping?.status === 'late' ? ' · late to ship' : ''}
                    {item.shipping?.status === 'to_ship' ? ' · needs shipping' : ''}
                  </div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 8px', borderRadius: 6, color: stage.tone, background: stage.bg }}>
                  {stage.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

export default function SellersRoute() {
  const navigate = useNavigate();
  const { sellers, currencyCode, storeUrl } = useLoaderData();
  const approved = sellers.filter((entry) => entry.seller.status === 'approved').length;
  return (
    <div className="consignment">
      <Header eyebrow="Sellers" title="Sellers" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        <p className="consignment-approval-meta" style={{ marginBottom: 14 }}>
          {sellers.length
            ? `${sellers.length} seller${sellers.length === 1 ? '' : 's'}, ${approved} approved. These are the same numbers each seller sees on their page.`
            : 'No one has applied to sell yet.'}
        </p>
        {sellers.map((seller) => <SellerCard key={seller.id} seller={seller} currency={currencyCode} storeUrl={storeUrl} />)}
      </div>
    </div>
  );
}
