/* eslint-disable react/prop-types */
import { useState } from 'react';
import { ChevronDown, Grid3X3, LayoutDashboard, List, Mail, MapPin, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import Header from '../../components/consignment/Header';
import AllListView from '../../components/consignment/AllListView';
import ItemGridCardContainer from '../../components/consignment/ItemGridCardContainer';
import ConsignmentFilterBar from '../../components/consignment/ConsignmentFilterBar';
import ConsignorInvite from '../../components/consignment/ConsignorInvite';
import { isOnlineSeller } from '../../components/consignment/WhoTag';
import { isSold, money, paidToDate, recordedPayoutGroups } from '../../lib/consignmentHelpers';
import { countryName } from '../../lib/addressFormats';
import { itemEarnings } from '../../lib/earnings.js';
import { setShipDays } from '../../consignmentApi';

function ShipDays({ consignor, usual, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(event) {
    setBusy(true);
    setError('');
    try {
      await setShipDays(consignor.id, Number(event.target.value));
      await onChanged?.();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="consignment-profile-row detail">
      <span className="consignment-profile-copy">
        <span className="consignment-profile-label">Ships sales within</span>
        <select className="consignment-select" aria-label="Ships sales within" value={consignor.sellerApplication?.shipWithinDays || 0} disabled={busy} onChange={change}>
          <option value={0}>{usual ? `Store's usual time (${usual} ${usual === 1 ? 'day' : 'days'})` : "Store's usual time"}</option>
          {Array.from({ length: 30 }, (_, index) => index + 1).map((days) => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
        </select>
        {error && <span role="alert">{error}</span>}
      </span>
    </div>
  );
}

export default function ConsignorDashboard({ consignor, storeSetup = {}, items, onBack, onStartIntake, onOpenItem, onDeleteConsignor, onEditConsignor, onStartPayout, onOpenPayoutReceipt, storeName = '', shipWithinDays, onAccessChanged }) {
  const [viewMode, setViewMode] = useState('grid');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Available');
  const [confirmingDeleteConsignor, setConfirmingDeleteConsignor] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  // Online sellers already have their own page on the store.
  const canInvite = !isOnlineSeller(consignor);
  const ownItemCount = (items || []).filter((item) => item.consignorId === consignor.id).length;

  const consignorItems = items.filter((item) => item.consignorId === consignor.id);
  const soldItems = consignorItems.filter((item) => isSold(item));
  const availableItems = consignorItems.filter((item) => !isSold(item));
  const unpaidItems = soldItems.filter((item) => !item.paidOut);
  const paidItems = soldItems.filter((item) => item.paidOut);
  const totalSales = soldItems.reduce((sum, item) => sum + Number(item.salePrice ?? item.price ?? 0), 0);
  const paidTotal = paidToDate(consignorItems);
  const payouts = recordedPayoutGroups(consignorItems)
    .map((group) => ({
      ...group,
      total: group.payoutTotal || group.items.reduce((sum, item) => sum + Number(item.payoutAmount || 0), 0),
    }))
    .sort((a, b) => String(b.payoutDate || '').localeCompare(String(a.payoutDate || '')));
  const amountDue = unpaidItems.reduce(
    (sum, item) => sum + itemEarnings(item, consignor.commissionPct),
    0,
  );

  const filteredItems = consignorItems.filter((item) => {
    const q = query.trim().toLowerCase();
    const matchesQuery = !q || `${item.description || ''} ${item.itemNumber || ''} ${item.type || ''} ${item.brand || ''}`
      .toLowerCase()
      .includes(q);
    const sold = isSold(item);
    const matchesStatus = statusFilter === 'All'
      || (statusFilter === 'Available' && !sold)
      || (statusFilter === 'SoldUnpaid' && sold && !item.paidOut)
      || (statusFilter === 'PaidArchived' && item.paidOut);
    return matchesQuery && matchesStatus;
  }).sort((a, b) => {
    const itemDate = (item) => String(
      item.dateSold
      || item.dateReceived
      || item.createdAt
      || item.created_at
      || '',
    );

    return itemDate(b).localeCompare(itemDate(a));
  });
  // The store's own country is left off, like a local mailing address.
  const country = consignor.country && consignor.country !== storeSetup.countryCode
    ? countryName(consignor.country)
    : '';
  const fullAddress = [consignor.address, consignor.city, consignor.province, consignor.postalCode, country]
    .filter(Boolean)
    .join(', ');
  const showLocation = (storeSetup.enabledLocationIds || []).length > 1 || Boolean(
    consignor.locationId && !(storeSetup.enabledLocationIds || []).includes(consignor.locationId),
  );
  const locationName = (storeSetup.locations || [])
    .find((location) => location.id === consignor.locationId)?.name || 'Not set';

  return (
    <>
      <Header
        eyebrow={`Consignor #${consignor.number}`}
        title={`${consignor.firstName} ${consignor.lastName}`}
        onBack={onBack}
        action={(
          <div className={`consignment-header-actions consignment-consignor-header-actions${canInvite ? ' has-invite' : ''}`}>
            <button className="consignment-btn consignment-consignor-add-items" onClick={onStartIntake}>
              <Plus size={17} /> Add items
            </button>
            {canInvite && (
              <button type="button" className="consignment-btn secondary" aria-expanded={showInvite} onClick={() => setShowInvite(!showInvite)}>
                <LayoutDashboard size={17} /> {consignor.portalCustomerId ? 'Dashboard' : 'Invite'}
              </button>
            )}
            <button className="consignment-btn secondary consignment-consignor-edit" onClick={onEditConsignor}>
              <Pencil size={17} /> Edit
            </button>
            <button
              className="consignment-btn danger consignment-consignor-delete"
              onClick={() => setConfirmingDeleteConsignor(true)}
            >
              <Trash2 size={17} /> Delete
            </button>
          </div>
        )}
      />
      <div className="consignment-body">
        {confirmingDeleteConsignor && (
          <div className="consignment-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 13 }}>
              Delete {consignor.firstName} {consignor.lastName} for good?
              {ownItemCount > 0 && ` Their ${ownItemCount} item${ownItemCount === 1 ? '' : 's'} and Shopify product${ownItemCount === 1 ? '' : 's'} are deleted too.`}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="consignment-btn secondary" style={{ padding: '8px 14px' }} onClick={() => setConfirmingDeleteConsignor(false)}>Cancel</button>
              <button className="consignment-btn danger" style={{ padding: '8px 14px' }} onClick={() => onDeleteConsignor(consignor.id, ownItemCount > 0)}>Delete</button>
            </div>
          </div>
        )}
        {showInvite && canInvite && (
          <ConsignorInvite consignor={consignor} storeName={storeName} onChanged={onAccessChanged} />
        )}
        <details className="consignment-card consignment-consignor-profile-details">
          <summary className="consignment-consignor-profile-summary">
            <span>Contact &amp; account details</span>
            <ChevronDown size={20} aria-hidden="true" />
          </summary>
          <section className="consignment-consignor-profile" aria-label="Consignor profile information">
            <div className="consignment-profile-row">
              <span className="consignment-profile-icon"><Phone size={17} /></span>
              <span className="consignment-profile-copy">
                <span className="consignment-profile-label">Phone</span>
                {consignor.phone ? <a className="consignment-profile-value consignment-profile-link" href={`tel:${String(consignor.phone).replace(/[^\d+]/g, '')}`}>{consignor.phone}</a> : <span className="consignment-profile-value">—</span>}
              </span>
            </div>
            <div className="consignment-profile-row">
              <span className="consignment-profile-icon"><Mail size={17} /></span>
              <span className="consignment-profile-copy">
                <span className="consignment-profile-label">Email</span>
                {consignor.email ? <a className="consignment-profile-value consignment-profile-link" href={`mailto:${consignor.email}`}>{consignor.email}</a> : <span className="consignment-profile-value">—</span>}
              </span>
            </div>
            <div className="consignment-profile-row">
              <span className="consignment-profile-icon"><MapPin size={17} /></span>
              <span className="consignment-profile-copy">
                <span className="consignment-profile-label">Address</span>
                {fullAddress ? <a className="consignment-profile-value consignment-profile-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`} target="_blank" rel="noopener noreferrer">{fullAddress}</a> : <span className="consignment-profile-value">—</span>}
              </span>
            </div>
            {showLocation && <div className="consignment-profile-row detail"><span className="consignment-profile-copy"><span className="consignment-profile-label">Store location</span><span className="consignment-profile-value">{locationName}</span></span></div>}
            <div className="consignment-profile-row detail"><span className="consignment-profile-copy"><span className="consignment-profile-label">Commission split</span><span className="consignment-profile-value">Consignor gets {consignor.commissionPct}%</span></span></div>
            {!canInvite && <ShipDays consignor={consignor} usual={shipWithinDays} onChanged={onAccessChanged} />}
            <div className="consignment-profile-row detail"><span className="consignment-profile-copy"><span className="consignment-profile-label">Joined</span><span className="consignment-profile-value">{consignor.dateJoined || '—'}</span></span></div>
            <div className="consignment-profile-row detail"><span className="consignment-profile-copy"><span className="consignment-profile-label">Unsold items</span><span className="consignment-profile-value">{consignor.unsoldPreference || 'Please return'}</span></span></div>
          </section>
        </details>

        <div className="consignment-consignor-stats">
          <div className="consignment-consignor-stat"><span>Amount due</span><strong>{money(amountDue)}</strong></div>
          <div className="consignment-consignor-stat"><span>Total sales</span><strong>{money(totalSales)}</strong></div>
          <div className="consignment-consignor-stat"><span>Paid to date</span><strong>{money(paidTotal)}</strong></div>
        </div>

        {payouts.length > 0 && (
          <section className="consignment-card consignment-consignor-payouts" aria-label="Payout history">
            <h3>Payout history</h3>
            {payouts.map((payout) => (
              <div className="consignment-consignor-payout-row" key={payout.payoutId}>
                <span>
                  <strong>{payout.payoutDate || 'Payout'}</strong>
                  <small>
                    {payout.items.length} item{payout.items.length === 1 ? '' : 's'}
                    {payout.payoutMethod ? ` · ${payout.payoutMethod}` : ''}
                    {payout.payoutReference ? ` · ${payout.payoutReference}` : ''}
                  </small>
                </span>
                <strong>{money(payout.total)}</strong>
                {onOpenPayoutReceipt && (
                  <button type="button" className="consignment-link-button" onClick={() => onOpenPayoutReceipt(payout.payoutId)}>
                    View receipt
                  </button>
                )}
              </div>
            ))}
          </section>
        )}

        <div className="consignment-consignor-items-head">
          <h3>Items on file</h3>
          <nav className="consignment-consignor-status-tabs" aria-label="Filter consignor items by status">
            <button type="button" className={`consignment-consignor-status-tab${statusFilter === 'Available' ? ' active' : ''}`} onClick={() => setStatusFilter('Available')}>
              {availableItems.length} Available
            </button>
            <button type="button" className={`consignment-consignor-status-tab${statusFilter === 'SoldUnpaid' ? ' active' : ''}`} onClick={() => setStatusFilter('SoldUnpaid')}>
              {unpaidItems.length} Sold / Unpaid
            </button>
            <button type="button" className={`consignment-consignor-status-tab${statusFilter === 'PaidArchived' ? ' active' : ''}`} onClick={() => setStatusFilter('PaidArchived')}>
              {paidItems.length} Paid / Archived
            </button>
            <button type="button" className={`consignment-consignor-status-tab${statusFilter === 'All' ? ' active' : ''}`} onClick={() => setStatusFilter('All')}>
              {consignorItems.length} All
            </button>
          </nav>
        </div>

        <ConsignmentFilterBar
          search={{
            value: query,
            onChange: setQuery,
            placeholder: 'Search item, SKU, or brand',
          }}
          views={{
            value: viewMode,
            onChange: setViewMode,
            ariaLabel: 'Choose consignor item view',
            options: [
              { value: 'list', label: 'List', icon: List },
              { value: 'grid', label: 'Grid', icon: Grid3X3 },
            ],
          }}
        />

        {filteredItems.length === 0 && (
          <div className="consignment-empty">
            <h3>No items match these filters</h3>
            <p>Change the search or filter selections to see other items.</p>
          </div>
        )}

        {filteredItems.length > 0 && viewMode === 'list' && (
          <AllListView saleSourceMode items={filteredItems} consignors={[consignor]} onOpenItem={onOpenItem} onStartPayout={onStartPayout} />
        )}

        {filteredItems.length > 0 && viewMode === 'grid' && (
          <div className="consignment-readable-grid">
            {filteredItems.map((item) => (
              <ItemGridCardContainer saleSourceMode key={item.id} item={item} consignor={consignor} showConsignor={false} onOpenItem={onOpenItem} onStartPayout={onStartPayout} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
