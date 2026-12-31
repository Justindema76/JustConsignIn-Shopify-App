/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control */
import { useEffect, useState } from 'react';
import { Check, UserPlus, X } from 'lucide-react';
import Header from '../../components/consignment/Header';
import { money } from '../../lib/consignmentHelpers';
import { WEIGHT_UNITS, exactShopifyCategory, gramsToUnit, guessKind, returnsSummary, shopifyCategorySearches, unitToGrams, weightUnitOf as weightOf } from '../../lib/recordDetails';
import { sellerListing } from '../../lib/itemFields';
import { searchShopifyCategories } from '../../consignmentApi';
import ShopifyProductPanel from '../../components/consignment/ShopifyProductPanel';
import '../../styles/consignment-approvals.css';

function shortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function ProfileLink({ href }) {
  if (!href || !/^https?:\/\//i.test(href)) return href || 'Not given';
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow">{href.replace(/^https?:\/\/(www\.)?/i, '')}</a>;
}

function ApplicantCard({ applicant, onSetStatus }) {
  const [busy, setBusy] = useState(false);
  const answers = {
    payoutEmail: '',
    categories: [],
    categoryNote: '',
    link: '',
    instagram: '',
    facebook: '',
    tiktok: '',
    youtube: '',
    website: '',
    shopName: '',
    bio: '',
    otherSites: [],
    sellerType: '',
    businessName: '',
    shippingPolicy: '',
    shippingPolicyUrl: '',
    returnsPolicy: '',
    returnsPolicyUrl: '',
    agreedAt: '',
    ...(applicant.sellerApplication || {}),
  };
  const address = [
    applicant.address,
    applicant.city,
    [applicant.province, applicant.postalCode].filter(Boolean).join(' '),
    applicant.country,
  ].filter(Boolean).join(', ');
  const act = async (status) => {
    setBusy(true);
    try {
      await onSetStatus(applicant.id, status);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div>
          <h3>{applicant.firstName} {applicant.lastName}</h3>
          <p className="consignment-approval-meta">
            {[applicant.email, applicant.phone, applicant.sellerAppliedAt && `Applied ${shortDate(applicant.sellerAppliedAt)}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="consignment-approval-actions">
          <button type="button" className="consignment-btn" disabled={busy} onClick={() => act('approved')}>
            <Check size={16} /> Approve seller
          </button>
          <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => act('declined')}>
            <X size={16} /> Decline
          </button>
        </div>
      </div>
      <dl className="consignment-approval-answers">
        <dt>Ships from</dt>
        <dd>{address || 'Not given'}</dd>
        <dt>E-Transfer</dt>
        <dd>{answers.payoutEmail || 'Not given'}</dd>
        <dt>Sells</dt>
        <dd>{[answers.categories.join(', '), answers.categoryNote].filter(Boolean).join(' · ') || 'Not given'}</dd>
        <dt>Shop name</dt>
        <dd>{answers.shopName || 'Not given'}</dd>
        <dt>About them</dt>
        <dd style={{ whiteSpace: 'pre-line' }}>{answers.bio || 'Not given'}</dd>
        <dt>Instagram</dt>
        <dd><ProfileLink href={answers.instagram} /></dd>
        <dt>TikTok</dt>
        <dd><ProfileLink href={answers.tiktok} /></dd>
        <dt>Facebook</dt>
        <dd><ProfileLink href={answers.facebook} /></dd>
        <dt>YouTube</dt>
        <dd><ProfileLink href={answers.youtube} /></dd>
        <dt>Website</dt>
        <dd><ProfileLink href={answers.website} /></dd>
        <dt>Also sells on</dt>
        <dd>
          {[...answers.otherSites, answers.link].filter(Boolean).length
            ? [...answers.otherSites, answers.link].filter(Boolean).map((href) => (
              <div key={href}><ProfileLink href={href} /></div>
            ))
            : 'Not given'}
        </dd>
        <dt>Sells as</dt>
        <dd>{{ private: 'A private person', business: `A business: ${answers.businessName || 'no name given'}` }[answers.sellerType] || 'Not given'}</dd>
        <dt>Shipping policy</dt>
        <dd style={{ whiteSpace: 'pre-line' }}>{answers.shippingPolicy || <ProfileLink href={answers.shippingPolicyUrl} />}</dd>
        <dt>Returns</dt>
        <dd>{returnsSummary(answers) || 'Not given'}</dd>
        <dt>More on returns</dt>
        <dd style={{ whiteSpace: 'pre-line' }}>{answers.returnsPolicy || <ProfileLink href={answers.returnsPolicyUrl} />}</dd>
        <dt>Rules</dt>
        <dd>{answers.agreedAt ? `Agreed ${shortDate(answers.agreedAt)}` : 'Not recorded'}</dd>
      </dl>
    </article>
  );
}

function SubmissionCard({ item, seller, tier2Enabled, weightUnit, onApprove, onDecline, onOpenConsignor }) {
  const parcel = item.parcel || {};
  const [listing, setListing] = useState(() => sellerListing(
    item,
    parcel.weightG ? String(gramsToUnit(parcel.weightG, weightUnit)) : '',
    weightOf(weightUnit),
  ));
  const [box, setBox] = useState({
    lengthCm: parcel.lengthCm ? String(parcel.lengthCm) : '',
    widthCm: parcel.widthCm ? String(parcel.widthCm) : '',
    heightCm: parcel.heightCm ? String(parcel.heightCm) : '',
  });
  const setBoxValue = (key) => (event) => setBox((current) => ({ ...current, [key]: event.target.value }));
  const unitLabel = WEIGHT_UNITS[weightOf(weightUnit)].label;
  const boxReady = ['lengthCm', 'widthCm', 'heightCm'].every((key) => Number(box[key]) > 0) && Number(listing.weight) > 0;
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const share = Number(item.commissionPct ?? seller?.commissionPct ?? 0);
  const priceNumber = Number(listing.shopifyPrice);

  // Start the Shopify category from the item's category when there is an
  // exact match; otherwise it is left for the store to pick.
  useEffect(() => {
    if (listing.shopifyCategoryId || !item.category) return undefined;
    let cancelled = false;
    (async () => {
      for (const term of shopifyCategorySearches(item.category, item.specifics?.kind || guessKind(item.category))) {
        const match = exactShopifyCategory(await searchShopifyCategories(term), term);
        if (match) return match;
      }
      return null;
    })()
      .then((match) => {
        if (!cancelled && match?.id) {
          setListing((current) => (current.shopifyCategoryId ? current : {
            ...current,
            shopifyCategoryId: match.id,
            shopifyCategoryName: match.fullName || match.name || '',
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [item.category]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (task) => {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  };

  const ready = tier2Enabled && listing.shopifyTitle.trim() && priceNumber > 0 && boxReady
    && !listing.media?.some((entry) => entry.pending);

  return (
    <article className="consignment-card consignment-approval-card">
      <p className="consignment-approval-meta">
        {seller ? (
          <button type="button" className="consignment-link-button" onClick={() => onOpenConsignor(seller.id)}>
            #{seller.number} {seller.firstName} {seller.lastName}
          </button>
        ) : 'Unknown seller'}
        {' · '}Item {item.itemNumber}
        {item.submittedAt && ` · Sent ${shortDate(item.submittedAt)}`}
      </p>
      <p className="consignment-approval-meta">
        {[item.category, item.brand, item.size && `Size ${item.size}`, item.condition, item.shipsFrom && `Ships from ${item.shipsFrom}`]
          .filter(Boolean)
          .join(' · ')}
      </p>

      <p className="consignment-approval-meta">
        This is the whole Shopify listing, filled in from what the seller sent. Check it, change anything, then approve.
      </p>
      <ShopifyProductPanel
        shopifyForm={listing}
        setShopifyForm={setListing}
        tier2Enabled={tier2Enabled}
        disabled={busy}
        embedded
        hideActions
        typeKind={item.specifics?.kind || guessKind(item.category)}
        typeCategory={item.category || ''}
      />

      <div className="consignment-field">
        <span className="consignment-label">
          Packed size{parcel.type ? ` (${parcel.type === 'custom' ? 'seller\'s own box' : parcel.type})` : ''}: length × width × height in cm. The packed weight ({unitLabel}) is in the listing above.
        </span>
        <div className="consignment-approval-parcel">
          {[['lengthCm', 'L'], ['widthCm', 'W'], ['heightCm', 'H']].map(([key, label]) => (
            <input key={key} className="consignment-input" type="number" min="0.5" step="0.1" inputMode="decimal" aria-label={label} placeholder={label} value={box[key]} onChange={setBoxValue(key)} />
          ))}
        </div>
        {!boxReady && <span className="consignment-approval-meta">Shipping can't be priced without the package size and weight.</span>}
      </div>
      {priceNumber > 0 && (
        <p className="consignment-approval-meta">
          Seller gets {money((priceNumber * share) / 100)} ({share}%), you keep {money((priceNumber * (100 - share)) / 100)}.
        </p>
      )}
      {item.quantity > 1 && (
        <p className="consignment-approval-meta">
          The seller has {item.quantity} of these. The listing stays up until all {item.quantity} sell.
        </p>
      )}

      {declining ? (
        <div className="consignment-approval-decline">
          <label className="consignment-field">
            <span className="consignment-label">Why? The seller sees this.</span>
            <textarea
              className="consignment-textarea"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="consignment-approval-actions">
            <button
              type="button"
              className="consignment-btn danger"
              disabled={busy || !reason.trim()}
              onClick={() => run(() => onDecline(item.id, reason.trim()))}
            >
              Decline item
            </button>
            <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setDeclining(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="consignment-approval-actions">
          <button
            type="button"
            className="consignment-btn"
            disabled={busy || !ready}
            onClick={() => run(() => onApprove(item.id, {
              title: listing.shopifyTitle.trim(),
              price: priceNumber,
              productDescription: listing.productDescription,
              listing,
              parcel: {
                type: parcel.type || 'custom',
                lengthCm: Number(box.lengthCm),
                widthCm: Number(box.widthCm),
                heightCm: Number(box.heightCm),
                weightG: unitToGrams(listing.weight, listing.weightUnit || weightUnit),
              },
            }))}
          >
            <Check size={16} /> {busy ? 'Listing…' : 'Approve and list'}
          </button>
          <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setDeclining(true)}>
            <X size={16} /> Decline
          </button>
        </div>
      )}
      {!tier2Enabled && (
        <p className="consignment-approval-meta">Listing items on your store needs the Shopify Sync plan.</p>
      )}
    </article>
  );
}

export default function ApprovalsScreen({
  applicants,
  submissions,
  consignors,
  sellerProgram,
  tier2Enabled,
  onSetSellerStatus,
  onApprove,
  onDecline,
  onOpenConsignor,
  onOpenSettings,
  weightUnit = 'KILOGRAMS',
}) {
  const consignorById = Object.fromEntries(consignors.map((entry) => [entry.id, entry]));
  const pending = applicants.filter((entry) => entry.sellerStatus === 'pending');
  const ordered = [...submissions].sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));

  return (
    <>
      <Header eyebrow="Sell with us" title="Approve" />
      <div className="consignment-body">
        {!sellerProgram?.enabled && (
          <section className="consignment-card consignment-approval-card">
            <h3>Seller sign-ups are off</h3>
            <p className="consignment-approval-meta">
              Turn on "Sell with us" in Settings to let people post their own items on your store.
              You approve each seller and each item, and sellers ship their own sales.
            </p>
            <div className="consignment-approval-actions">
              <button type="button" className="consignment-btn" onClick={onOpenSettings}>Open Settings</button>
            </div>
          </section>
        )}
        {sellerProgram?.enabled && !sellerProgram.sellerLocationId && (
          <section className="consignment-card consignment-approval-card">
            <h3>Choose where seller items are stocked</h3>
            <p className="consignment-approval-meta">
              Seller items are stocked at your store right now, so buyers are offered pickup for items you don't have.
              In Settings, under Sell with us, choose a location with local pickup off.
            </p>
            <div className="consignment-approval-actions">
              <button type="button" className="consignment-btn" onClick={onOpenSettings}>Open Settings</button>
            </div>
          </section>
        )}

        <h2 className="consignment-section-title"><UserPlus size={17} /> New sellers ({pending.length})</h2>
        {pending.length === 0
          ? <div className="consignment-card"><div className="consignment-empty-small">No one is waiting.</div></div>
          : pending.map((applicant) => (
            <ApplicantCard key={applicant.id} applicant={applicant} onSetStatus={onSetSellerStatus} />
          ))}

        <h2 className="consignment-section-title"><Check size={17} /> Items to approve ({ordered.length})</h2>
        {ordered.length === 0
          ? <div className="consignment-card"><div className="consignment-empty-small">No items waiting.</div></div>
          : ordered.map((item) => (
            <SubmissionCard
              key={item.id}
              item={item}
              seller={consignorById[item.consignorId]}
              tier2Enabled={tier2Enabled}
              weightUnit={weightUnit}
              onApprove={onApprove}
              onDecline={onDecline}
              onOpenConsignor={onOpenConsignor}
            />
          ))}
      </div>
    </>
  );
}
