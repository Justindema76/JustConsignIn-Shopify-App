/* eslint-disable react/prop-types */

import { useEffect, useState } from 'react';
import { ITEM_KINDS, guessKind } from '../lib/recordDetails';
import { MapPin, MousePointerClick, Store } from 'lucide-react';
import { Outlet, redirect, useFetcher, useLoaderData, useLocation, useNavigate } from 'react-router';
import { InSettings } from '../components/consignment/InSettings';
import { authenticate } from '../shopify.server';
import { PLANS, getActivePlan, planAllows } from '../billing.server';
import {
  getConsignmentLocations,
  saveConsignmentLocations,
} from '../locations.server';
import { DEFAULT_SELLER_RULES, categoryNames, getSellerProgram, saveSellerProgram } from '../seller-program.server';
import { getStoreButtons, saveStoreButtons, StoreButtonsError } from '../store-buttons.server';
import { emailReady } from '../email.server';
import { pricesReady, setUpSellerShipping } from '../seller-shipping.server';
import { syncStoreMenu } from '../store-menu.server';
import { getStockLocations, moveAllSellerStock } from '../seller-stock.server';
import Header from '../components/consignment/Header';
import '../styles/consignment-global.css';
import '../styles/consignment-forms.css';
import '../styles/consignment-settings.css';

export const loader = async ({ request }) => {
  // Settings opens on Plan and pricing.
  const url = new URL(request.url);
  if (url.pathname.replace(/\/$/, '') === '/app/settings' && !url.searchParams.get('tab')) {
    throw redirect(`/app/settings/plans${url.search}`);
  }
  const { admin, session } = await authenticate.admin(request);
  const activePlan = await getActivePlan(admin);

  // Locations must never break the settings page; show the error in place.
  let locationData = null;
  let locationError = null;
  try {
    locationData = await getConsignmentLocations(admin);
  } catch (error) {
    console.error('Could not load Shopify locations', error);
    locationError = 'Could not load your Shopify locations. Reload to try again.';
  }

  let sellerProgram = null;
  try {
    sellerProgram = {
      ...(await getSellerProgram(admin)),
      defaultRules: DEFAULT_SELLER_RULES,
      stockLocations: await getStockLocations(admin),
    };
  } catch (error) {
    console.error('Could not load seller settings', error);
  }

  let storeButtons = null;
  try {
    const { settings, shopEmail } = await getStoreButtons(admin);
    storeButtons = {
      // The box starts with the store's own email from Shopify.
      settings: { ...settings, emailTo: settings.emailTo || shopEmail },
      emails: emailReady(),
      // Opens the store's theme on a product page with the buttons added,
      // ready to save. The theme owner still presses Save.
      // eslint-disable-next-line no-undef
      addUrl: `https://${session.shop}/admin/themes/current/editor?template=product&addAppBlockId=${process.env.SHOPIFY_API_KEY || ''}/product-buttons&target=mainSection`,
    };
  } catch (error) {
    console.error('Could not load the product page buttons', error);
  }

  const marketplace = planAllows(activePlan, 'marketplace');
  return { activePlan, marketplace, plans: PLANS, locationData, locationError, sellerProgram, storeButtons };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  if (formData.get('intent') === 'save-store-buttons') {
    try {
      const settings = await saveStoreButtons(admin, JSON.parse(String(formData.get('settings') || '{}')));
      return { ok: true, intent: 'save-store-buttons', settings };
    } catch (error) {
      if (error instanceof StoreButtonsError) return { ok: false, intent: 'save-store-buttons', error: error.message };
      console.error('Could not save the product page buttons', error);
      return { ok: false, intent: 'save-store-buttons', error: 'Could not save. Please try again.' };
    }
  }

  if (formData.get('intent') === 'save-seller-program') {
    try {
      const wanted = JSON.parse(String(formData.get('settings') || '{}'));
      if (wanted.enabled && !planAllows(await getActivePlan(admin), 'marketplace')) {
        return { ok: false, intent: 'save-seller-program', error: 'Sell with us is part of the Marketplace plan. Change your plan under Pricing to turn it on.' };
      }
      const before = (await getSellerProgram(admin)).settings;
      const settings = await saveSellerProgram(
        admin,
        String(formData.get('shopId') || ''),
        JSON.parse(String(formData.get('settings') || '{}')),
      );
      // New or removed categories show up in the store menu.
      if (categoryNames(settings).join('|') !== categoryNames(before).join('|')) {
        await syncStoreMenu(admin, settings.categories || []).catch((error) => console.warn('Menu sync', error?.message));
      }
      // A new seller location: move the seller items already listed there.
      let moved = null;
      if (settings.sellerLocationId && settings.sellerLocationId !== before.sellerLocationId) {
        moved = await moveAllSellerStock(admin, settings.sellerLocationId).catch(() => null);
      }
      // Checkout shipping for seller items, once all the prices are set.
      let shipping = null;
      if (settings.enabled && settings.labelPaidBy !== 'seller' && pricesReady(settings.shippingPrices)) {
        const { session } = await authenticate.admin(request);
        shipping = await setUpSellerShipping(admin, settings.sellerLocationId, session.shop).catch((error) => {
          console.error('Could not set up seller shipping', error);
          return { ok: false, problem: `Saved, but Shopify did not accept the checkout shipping setup: ${error.message}` };
        });
      }
      return { ok: true, intent: 'save-seller-program', settings, moved, shipping };
    } catch (error) {
      console.error('Could not save seller settings', error);
      return { ok: false, intent: 'save-seller-program', error: 'Could not save. Please try again.' };
    }
  }

  if (formData.get('intent') !== 'save-locations') {
    return { ok: false, error: 'Unknown action.' };
  }

  try {
    const shopId = String(formData.get('shopId') || '');
    const enabledIds = JSON.parse(String(formData.get('enabledIds') || '[]'));
    const saved = await saveConsignmentLocations(admin, shopId, enabledIds);
    return { ok: true, enabledIds: saved };
  } catch (error) {
    console.error('Could not save consignment locations', error);
    return { ok: false, error: 'Could not save locations. Please try again.' };
  }
};

// The categories sellers pick from when they sign up and post an item.
// Each item's category becomes its Shopify product type, and it is added
// to a hand-picked collection with the same name if the store has one.
function CategoryListEditor({ categories, disabled, onChange }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return;
    if (!categories.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
      onChange([...categories, { name, kind: guessKind(name) }]);
    }
    setDraft('');
  };
  const move = (index, step) => {
    const next = [...categories];
    const [entry] = next.splice(index, 1);
    next.splice(index + step, 0, entry);
    onChange(next);
  };
  return (
    <div className="consignment-form-field" style={{ marginTop: 12 }}>
      <span className="consignment-label">Categories sellers can choose</span>
      <p className="consignment-form-help" style={{ margin: '0 0 8px' }}>
        Sellers pick from this list when they sign up and when they post an item. The type decides the extra
        questions they answer (measurements for clothing, authentication for signed items, and so on). The category
        becomes the Shopify product type, and the item is added to your collection with the same name if you have one.
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {categories.map(({ name, kind }, index) => (
          <li key={name} className="consignment-card" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, minWidth: 120 }}>{name}</span>
            <select
              className="consignment-select"
              style={{ width: 'auto' }}
              value={kind}
              disabled={disabled}
              aria-label={`Type of ${name}`}
              onChange={(event) => onChange(categories.map((entry) => (entry.name === name ? { ...entry, kind: event.target.value } : entry)))}
            >
              {ITEM_KINDS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
            <button type="button" className="consignment-btn secondary" disabled={disabled || index === 0} onClick={() => move(index, -1)} aria-label={`Move ${name} up`}>↑</button>
            <button type="button" className="consignment-btn secondary" disabled={disabled || index === categories.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${name} down`}>↓</button>
            <button type="button" className="consignment-btn secondary" disabled={disabled || categories.length === 1} onClick={() => onChange(categories.filter((entry) => entry.name !== name))}>Remove</button>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input
          className="consignment-input"
          value={draft}
          maxLength={60}
          disabled={disabled || categories.length >= 50}
          aria-label="New category"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="consignment-btn" disabled={disabled || !draft.trim()} onClick={add}>Add category</button>
      </div>
    </div>
  );
}

// Seller items must be stocked somewhere with no local pickup, or the store
// would offer pickup for things it doesn't have.
function SellerLocationPicker({ locations, value, disabled, onChange }) {
  if (!locations) {
    return <p className="consignment-form-help" style={{ marginTop: 12 }}>Could not load your Shopify locations. Reload to try again.</p>;
  }
  const chosen = locations.find((entry) => entry.id === value);
  const noPickup = locations.filter((entry) => !entry.pickup);
  return (
    <label className="consignment-form-field" style={{ marginTop: 12 }}>
      <span className="consignment-label">Stock seller items at</span>
      <select className="consignment-select" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose a location…</option>
        {locations.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}{entry.pickup ? ' (offers local pickup)' : ''}
          </option>
        ))}
      </select>
      {(!chosen || chosen.pickup) && (
        <p className="consignment-form-help" style={{ color: '#b42318' }}>
          {chosen
            ? `${chosen.name} offers local pickup, so buyers would be offered pickup for items you don't have.`
            : 'Until you choose, seller items are stocked at your store and buyers are offered pickup there.'}
          {noPickup.length === 0
            ? ' In Shopify, go to Settings, then Locations, add a location for seller items with local pickup left off, then reload this page and choose it.'
            : ' Choose a location with no local pickup.'}
        </p>
      )}
      {chosen && !chosen.pickup && (
        <p className="consignment-form-help">Seller items are stocked here, so buyers only get shipping for them.</p>
      )}
    </label>
  );
}

const BOX_LABELS = {
  envelope: 'Padded envelope',
  small: 'Small box',
  medium: 'Medium box',
  large: 'Large box',
};

// What buyers pay at checkout to ship seller items. Each seller is its own
// package; extra items from the same seller go in the same box.
function SellerShippingPrices({ prices, paidBy, disabled, onChange, onPaidBy, result }) {
  const value = prices || {};
  const set = (key, entry) => onChange({ ...value, [key]: entry });
  const choice = paidBy === 'seller' ? 'seller' : 'buyer';
  return (
    <div className="consignment-form-field" style={{ marginTop: 12 }}>
      <span className="consignment-label">Who pays for seller shipping labels</span>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <input type="radio" name="labelPaidBy" checked={choice === 'buyer'} disabled={disabled} onChange={() => onPaidBy('buyer')} />
        <span>The buyer, at checkout, using the prices below. You buy the label and keep the difference.</span>
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 10 }}>
        <input type="radio" name="labelPaidBy" checked={choice === 'seller'} disabled={disabled} onChange={() => onPaidBy('seller')} />
        <span>The seller. Buyers get free shipping on seller items, and the label you buy comes off the seller's payout.</span>
      </label>
      {choice === 'buyer' && (<>
      <span className="consignment-label">Seller shipping prices (what buyers pay)</span>
      <p className="consignment-form-help">
        Each seller ships from their own address, so the buyer pays for each seller's box: the price for the biggest box in
        their part of the cart, plus the extra-item price for every other item from that seller. Several sellers are added
        together. Put your markup in these prices: you buy the labels at your Shopify Shipping rates and keep the difference.
      </p>
      <div className="consignment-form-grid">
        {Object.keys(BOX_LABELS).map((size) => (
          <label key={size} className="consignment-form-field">
            <span className="consignment-label">{BOX_LABELS[size]} ($)</span>
            <input
              className="consignment-input"
              inputMode="decimal"
              value={value[size] ?? ''}
              disabled={disabled}
              onChange={(event) => set(size, event.target.value)}
            />
          </label>
        ))}
        <label className="consignment-form-field">
          <span className="consignment-label">Each extra item from the same seller ($)</span>
          <input
            className="consignment-input"
            inputMode="decimal"
            value={value.extraItem ?? ''}
            disabled={disabled}
            onChange={(event) => set('extraItem', event.target.value)}
          />
        </label>
      </div>
      <p className="consignment-form-help">
        Checkout shipping for seller items turns on when all four box prices are filled in. Shopify only allows this on the
        Advanced plan, the Shopify plan paid yearly, or with its carrier-calculated shipping add-on.
      </p>
      </>)}
      {result && !result.ok && <p className="consignment-form-help" style={{ color: '#b42318' }}>{result.problem}</p>}
      {result?.ok && <p className="consignment-form-help" style={{ color: '#14532d' }}>Checkout shipping for seller items is on ({result.items} seller item{result.items === 1 ? '' : 's'}).</p>}
    </div>
  );
}

function SellerProgramSection({ sellerProgram, marketplace }) {
  const fetcher = useFetcher();
  const withRules = (value) => (value ? { ...value, terms: value.terms || sellerProgram?.defaultRules || '' } : null);
  const [settings, setSettings] = useState(withRules(sellerProgram?.settings));
  const [dirty, setDirty] = useState(false);
  const isSaving = fetcher.state !== 'idle';

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.intent === 'save-seller-program' && fetcher.data.ok) {
      setSettings(withRules(fetcher.data.settings));
      setDirty(false);
    }
  }, [fetcher.state, fetcher.data]);

  if (!settings) {
    return (
      <section className="consignment-form-section">
        <div className="consignment-form-section-body">
          <p className="consignment-form-help">Could not load the Sell with us settings. Reload to try again.</p>
        </div>
      </section>
    );
  }

  const update = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };
  const pageUrl = `${(sellerProgram.storefrontUrl || '').replace(/\/$/, '')}/apps/sell`;
  const failed = fetcher.data?.intent === 'save-seller-program' && !fetcher.data.ok;

  return (
    <section className="consignment-form-section">
      <div className="consignment-form-section-head">
        <span className="consignment-form-section-marker" aria-hidden="true" />
        <Store size={17} aria-hidden="true" />
        <div>
          <h2>Sell with us</h2>
          <p>
            Let people post their own items on your store. You approve each
            seller and each item. Sellers ship their own sales.
          </p>
        </div>
      </div>

      <div className="consignment-form-section-body">
        <label className="consignment-card" style={{ display: 'flex', gap: 12, padding: 14, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.enabled}
            disabled={isSaving}
            onChange={(event) => update('enabled', event.target.checked)}
            style={{ marginTop: 3 }}
          />
          <div>
            <strong>Take sign-ups and new items</strong>
            <p className="consignment-form-help" style={{ marginTop: 4 }}>
              Seller page: {pageUrl}. Add it to your store menu as a link.
            </p>
            {!marketplace && (
              <p className="consignment-form-help" style={{ marginTop: 4, fontWeight: 600 }}>
                Sell with us, Make an offer and the watch list come with the Marketplace plan.
              </p>
            )}
          </div>
        </label>

        <div className="consignment-form-grid consignment-form-grid-2" style={{ marginTop: 12 }}>
          <label className="consignment-form-field">
            <span className="consignment-label">Seller gets (% of sale price)</span>
            <input
              className="consignment-input"
              type="number"
              min="1"
              max="100"
              value={settings.sellerShare}
              disabled={isSaving}
              onChange={(event) => update('sellerShare', event.target.value)}
            />
            <p className="consignment-form-help">For new sellers. Change one seller on their page.</p>
          </label>
          <label className="consignment-form-field">
            <span className="consignment-label">Seller ships within (days)</span>
            <input
              className="consignment-input"
              type="number"
              min="1"
              max="30"
              value={settings.shipWithinDays}
              disabled={isSaving}
              onChange={(event) => update('shipWithinDays', event.target.value)}
            />
          </label>
          <label className="consignment-form-field">
            <span className="consignment-label">Items one seller can have waiting</span>
            <input
              className="consignment-input"
              type="number"
              min="1"
              max="100"
              value={settings.maxWaiting}
              disabled={isSaving}
              onChange={(event) => update('maxWaiting', event.target.value)}
            />
          </label>
          <label className="consignment-form-field">
            <span className="consignment-label">Pay sellers after (days from delivery)</span>
            <input
              className="consignment-input"
              type="number"
              min="0"
              max="60"
              value={settings.returnDays}
              disabled={isSaving}
              onChange={(event) => update('returnDays', event.target.value)}
            />
            <p className="consignment-form-help">Counted from the day the item is delivered. Shown in the seller rules.</p>
          </label>
        </div>

        <SellerLocationPicker
          locations={sellerProgram.stockLocations}
          value={settings.sellerLocationId || ''}
          disabled={isSaving}
          onChange={(value) => update('sellerLocationId', value)}
        />
        <SellerShippingPrices
          prices={settings.shippingPrices}
          paidBy={settings.labelPaidBy}
          disabled={isSaving}
          onChange={(value) => update('shippingPrices', value)}
          onPaidBy={(value) => update('labelPaidBy', value)}
          result={fetcher.data?.intent === 'save-seller-program' ? fetcher.data.shipping : null}
        />
        {fetcher.data?.intent === 'save-seller-program' && fetcher.data.moved && (fetcher.data.moved.moved > 0 || fetcher.data.moved.skipped > 0) && (
          <p className="consignment-form-help">
            Moved {fetcher.data.moved.moved} listed seller item{fetcher.data.moved.moved === 1 ? '' : 's'} to the new location.
            {fetcher.data.moved.skipped > 0 ? ` ${fetcher.data.moved.skipped} could not be moved (sold or on an order).` : ''}
          </p>
        )}

        <CategoryListEditor
          categories={settings.categories || []}
          disabled={isSaving}
          onChange={(value) => update('categories', value)}
        />

        <label className="consignment-form-field" style={{ marginTop: 12 }}>
          <span className="consignment-label">Seller rules (shown when people sign up)</span>
          <textarea
            className="consignment-textarea"
            rows={14}
            maxLength={8000}
            value={settings.terms}
            disabled={isSaving}
            onChange={(event) => update('terms', event.target.value)}
          />
          <p className="consignment-form-help">
            {'{share}'}, {'{storeKeeps}'}, {'{days}'} and {'{returnDays}'} are filled in from the numbers above.
            Clear the box to go back to the standard rules.
          </p>
        </label>

        {failed && (
          <p className="consignment-form-help" style={{ color: '#b42318' }}>{fetcher.data.error}</p>
        )}

        <div className="consignment-form-actions-inner">
          <button
            type="button"
            className="consignment-btn"
            disabled={isSaving || !dirty}
            onClick={() => fetcher.submit(
              {
                intent: 'save-seller-program',
                shopId: sellerProgram.shopId,
                settings: JSON.stringify(settings),
              },
              { method: 'post' },
            )}
          >
            {isSaving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </section>
  );
}

function LocationsSection({ locationData, locationError }) {
  const fetcher = useFetcher();
  const [enabledIds, setEnabledIds] = useState(locationData?.enabledIds || []);
  const [dirty, setDirty] = useState(false);
  const isSaving = fetcher.state !== 'idle';

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.ok) {
      setEnabledIds(fetcher.data.enabledIds);
      setDirty(false);
    }
  }, [fetcher.state, fetcher.data]);

  const toggle = (id) => {
    setEnabledIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
    setDirty(true);
  };

  const save = () => {
    fetcher.submit(
      {
        intent: 'save-locations',
        shopId: locationData.shopId,
        enabledIds: JSON.stringify(enabledIds),
      },
      { method: 'post' },
    );
  };

  const locations = locationData?.locations || [];
  const showDefaultNote = locationData?.isDefault && !dirty;

  return (
    <section className="consignment-form-section">
      <div className="consignment-form-section-head">
        <span className="consignment-form-section-marker" aria-hidden="true" />
        <MapPin size={17} aria-hidden="true" />
        <div>
          <h2>Locations</h2>
          <p>
            Imported from your Shopify locations. Choose which ones accept
            consignors. Manage names and addresses in Shopify.
          </p>
        </div>
      </div>

      <div className="consignment-form-section-body">
        {locationError ? (
          <p className="consignment-form-help">{locationError}</p>
        ) : locations.length === 0 ? (
          <p className="consignment-form-help">
            No locations found. Add a location in Shopify under Settings → Locations.
          </p>
        ) : (
          <>
            {showDefaultNote && (
              <p className="consignment-form-help" style={{ marginBottom: 12 }}>
                {enabledIds.length
                  ? 'Your store location was enabled automatically. Save to confirm.'
                  : 'No locations are enabled yet. Choose the stores that accept consignors and save.'}
              </p>
            )}

            <div style={{ display: 'grid', gap: 10 }}>
              {locations.map((location) => {
                const checked = enabledIds.includes(location.id);
                return (
                  <label
                    key={location.id}
                    className="consignment-card"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: 14,
                      cursor: isSaving ? 'default' : 'pointer',
                      opacity: location.isActive ? 1 : 0.7,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isSaving}
                      onChange={() => toggle(location.id)}
                      style={{ marginTop: 3 }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <strong>{location.name}</strong>
                        <span
                          className={`consignment-badge ${location.isActive ? 'active' : 'returned'}`}
                        >
                          {location.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      {location.addressLines.length > 0 && (
                        <p className="consignment-form-help" style={{ marginTop: 4 }}>
                          {location.addressLines.join(', ')}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            {fetcher.data && !fetcher.data.ok && (
              <p className="consignment-form-help" style={{ color: '#b42318' }}>
                {fetcher.data.error}
              </p>
            )}

            <div className="consignment-form-actions-inner">
              <button
                type="button"
                className="consignment-btn"
                disabled={isSaving || (!dirty && !locationData?.isDefault)}
                onClick={save}
              >
                {isSaving ? 'Saving…' : 'Save locations'}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

// Which products get Make an offer, Ask a question and the watch list.
function StoreButtonsSection({ storeButtons, marketplace }) {
  const fetcher = useFetcher();
  const [settings, setSettings] = useState(storeButtons?.settings);
  const [dirty, setDirty] = useState(false);
  const saving = fetcher.state !== 'idle';
  const result = fetcher.data;

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.ok) setDirty(false);
  }, [fetcher.state, fetcher.data]);

  const box = (key, label) => (
    <label key={key} style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 36, cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={settings[key]}
        disabled={saving || !marketplace}
        onChange={(event) => { setSettings({ ...settings, [key]: event.target.checked }); setDirty(true); }}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <section className="consignment-form-section" style={{ marginBottom: 18 }}>
      <div className="consignment-form-section-head">
        <span className="consignment-form-section-marker" aria-hidden="true" />
        <MousePointerClick size={17} aria-hidden="true" />
        <div>
          <h2>Buttons on your product pages</h2>
          <p>Choose which products get each button. They work in any store theme.</p>
        </div>
      </div>
      <div className="consignment-form-section-body">
        {!settings ? <p className="consignment-form-help">Could not load these settings. Reload to try again.</p> : (
          <>
            {!marketplace && <p className="consignment-form-help" style={{ fontWeight: 600 }}>These buttons come with the Marketplace plan.</p>}
            <div className="consignment-form-grid consignment-form-grid-3">
              <div className="consignment-card" style={{ padding: 14 }}>
                <strong>Make an offer</strong>
                {box('offers', 'Seller and consignor items')}
                {box('ownOffers', 'Your own products')}
                <p className="consignment-form-help">You also choose on each product. Online sellers choose for their own items.</p>
              </div>
              <div className="consignment-card" style={{ padding: 14 }}>
                <strong>Ask a question</strong>
                {box('questions', 'Seller and consignor items')}
                {box('ownQuestions', 'Your own products')}
                <p className="consignment-form-help">Says “Ask the seller” on online sellers' items and “Ask the store” on the rest.</p>
              </div>
              <div className="consignment-card" style={{ padding: 14 }}>
                <strong>Add to watch list</strong>
                {box('watch', 'All products')}
              </div>
            </div>
            {storeButtons.emails && <div className="consignment-card" style={{ padding: 14, marginTop: 12 }}>
              <strong>Emails to you</strong>
              {box('emailMe', 'Email me when there is a new offer or question')}
              {settings.emailMe && (
                <label className="consignment-form-field" style={{ maxWidth: 420, marginTop: 6 }}>
                  <span className="consignment-label">Send them to</span>
                  <input
                    className="consignment-input"
                    type="email"
                    value={settings.emailTo}
                    disabled={saving || !marketplace}
                    onChange={(event) => { setSettings({ ...settings, emailTo: event.target.value }); setDirty(true); }}
                  />
                </label>
              )}
              <p className="consignment-form-help">Online sellers are emailed about their own items. Shoppers are emailed when a question is answered or an offer is accepted or declined.</p>
            </div>}
            {result && !result.ok && <p className="consignment-form-help" style={{ color: '#b42318' }}>{result.error}</p>}
            {result?.ok && !dirty && <p className="consignment-form-help" style={{ color: '#14532d' }}>Saved.</p>}
            <div className="consignment-form-actions-inner" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a className="consignment-btn secondary" href={storeButtons.addUrl} target="_blank" rel="noreferrer">Add the buttons to my product page</a>
              <button
                type="button"
                className="consignment-btn"
                disabled={saving || !dirty}
                onClick={() => fetcher.submit({ intent: 'save-store-buttons', settings: JSON.stringify(settings) }, { method: 'post' })}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
            <p className="consignment-form-help">You add the buttons once. It opens your theme with them in place, and you press Save there.</p>
          </>
        )}
      </div>
    </section>
  );
}

// The Settings menu. Plan, Store menu and Social media are their own pages,
// shown in here; Locations and Sell with us are sections of this page.
const TABS = [
  { group: 'Account', key: 'plans', label: 'Plan and pricing', to: '/app/settings/plans' },
  { group: 'Account', key: 'locations', label: 'Locations', to: '/app/settings?tab=locations' },
  { group: 'Account', key: 'paypal', label: 'PayPal payouts', to: '/app/settings/paypal' },
  { group: 'Your store', key: 'menu', label: 'Store menu', needs: 'growth', to: '/app/settings/menu' },
  { group: 'Your store', key: 'social', label: 'Social media', needs: 'growth', to: '/app/settings/social' },
  { group: 'Sellers', key: 'sell', label: 'Sell with us', needs: 'marketplace', to: '/app/settings?tab=sell' },
];

function allowed(activePlan, needs) {
  if (!needs) return true;
  if (needs === 'growth') return activePlan === 'TIER2' || activePlan === 'MARKETPLACE';
  return activePlan === 'MARKETPLACE';
}

function currentTab(location) {
  const page = location.pathname.replace(/\/$/, '').split('/').pop();
  if (['plans', 'menu', 'social', 'paypal'].includes(page)) return page;
  const asked = new URLSearchParams(location.search).get('tab');
  return asked === 'sell' ? 'sell' : 'locations';
}

export default function SettingsRoute() {
  const navigate = useNavigate();
  const location = useLocation();
  const { activePlan, marketplace, plans, locationData, locationError, sellerProgram, storeButtons } = useLoaderData();
  const tab = currentTab(location);
  const groups = [...new Set(TABS.map((entry) => entry.group))];
  const planName = plans[activePlan]?.displayName || '';

  return (
    <div className="consignment">
      <Header eyebrow="Preferences" title="Settings" onBack={() => navigate('/app')} />
      <div className="consignment-body settings-body">
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="Settings menu">
            {groups.map((group) => (
              <div key={group}>
                <div className="settings-nav-group">{group}</div>
                {TABS.filter((entry) => entry.group === group).map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className={tab === entry.key ? 'active' : ''}
                    aria-current={tab === entry.key ? 'page' : undefined}
                    onClick={() => navigate(entry.to)}
                  >
                    <span>{entry.label}</span>
                    {entry.key === 'plans' && planName && <small>{planName}</small>}
                    {entry.needs && !allowed(activePlan, entry.needs) && <small>{entry.needs === 'growth' ? 'Growth' : 'Marketplace'}</small>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="settings-panel">
            {tab === 'locations' && <LocationsSection locationData={locationData} locationError={locationError} />}
            {tab === 'sell' && <StoreButtonsSection storeButtons={storeButtons} marketplace={marketplace} />}
            {tab === 'sell' && <SellerProgramSection sellerProgram={sellerProgram} marketplace={marketplace} />}
            <InSettings.Provider value>
              <Outlet />
            </InSettings.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}
