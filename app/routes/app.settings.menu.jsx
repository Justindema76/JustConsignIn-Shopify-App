/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control */
import { useEffect, useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import { MenuPictureButton, MenuPicturePanel } from '../components/consignment/MenuPicture';
import { getSellerProgram } from '../seller-program.server';
import { keepProductTypes } from '../product-types.server';
import { sellerShopNames } from '../seller-portal.server';
import { MenuError, defaultMenu, ensureStoreMenu, keepPictures, loadStoreMenu, saveStoreMenu, syncCategories } from '../store-menu.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';
import '../styles/consignment-forms.css';

// The store's top menu bar and "All categories" drawer. The theme draws
// both from this list, so the store owner controls every link here.

const PAGES_QUERY = `#graphql
  query MenuPages {
    collections(first: 250, sortKey: TITLE) { nodes { title handle } }
  }
`;

async function loadPages(admin) {
  const payload = await admin.graphql(PAGES_QUERY).then((response) => response.json()).catch(() => ({}));
  return {
    choices: [
      { title: 'All items', url: '/collections/all' },
      ...(payload.data?.collections?.nodes || []).map((node) => ({ title: node.title, url: `/collections/${node.handle}` })),
      { title: 'How it works', url: '/pages/how-it-works' },
      { title: 'FAQ', url: '/pages/faq' },
      { title: 'Consign with us', url: '/pages/consign' },
      { title: 'Sell with us', url: '/apps/sell' },
      { title: 'Watch list', url: '/apps/sell/watchlist' },
      { title: 'My account', url: '/account' },
    ],
  };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'storeMenu');
  if (locked) return { locked };
  const program = await getSellerProgram(admin);
  const pages = await loadPages(admin);
  const items = await ensureStoreMenu(admin, program.settings.categories || [], session.shop);
  return { items, label: (await loadStoreMenu(admin, session.shop)).label, pages: pages.choices };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const actionLock = await pageLock(admin, session.shop, 'storeMenu');
  if (actionLock) return lockedReply(actionLock);
  const form = await request.formData();
  try {
    const intent = form.get('intent');
    const categories = (await getSellerProgram(admin)).settings.categories || [];
    if (intent === 'reset') {
      await saveStoreMenu(admin, keepPictures(defaultMenu(categories), (await loadStoreMenu(admin, session.shop)).items), session.shop);
      await keepProductTypes(admin, categories, session.shop, await sellerShopNames(admin), true);
      return { ok: true, items: (await loadStoreMenu(admin, session.shop)).items, message: 'Menu rebuilt from your categories.' };
    }
    let items = JSON.parse(String(form.get('items') || '[]'));
    if (intent === 'add-categories') items = syncCategories(items, categories);
    const before = (await loadStoreMenu(admin, session.shop)).items;
    let saved = await saveStoreMenu(admin, items, session.shop, form.has('label') ? String(form.get('label')) : undefined);
    // "Show your collections" or "Show brands" was changed: fill it in now.
    const boxes = (list) => JSON.stringify(list.map((item) => [item.url, item.stock, item.brands]).filter(([, stock, brands]) => stock !== undefined || brands !== undefined).sort());
    if (boxes(before) !== boxes(saved)) {
      await keepProductTypes(admin, categories, session.shop, await sellerShopNames(admin), true);
      saved = (await loadStoreMenu(admin, session.shop)).items;
    }
    return { ok: true, items: saved, message: 'Menu saved. Your store shows it now.' };
  } catch (error) {
    if (error instanceof MenuError) return { ok: false, message: error.message };
    console.error('Store menu', error);
    return { ok: false, message: `Could not save: ${error.message}` };
  }
};

const box = { border: '1px solid #e3e3e3', borderRadius: 10, padding: 14, background: '#fff', display: 'grid', gap: 10 };
const row = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };

function move(list, index, by) {
  const next = [...list];
  const to = index + by;
  if (to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

function LinkFields({ link, onChange, onRemove, onUp, onDown, listId }) {
  const [picking, setPicking] = useState(false);
  return (
    <div style={row}>
      <MenuPictureButton link={link} open={picking} onClick={() => setPicking(!picking)} />
      <input className="consignment-input" style={{ flex: '1 1 160px' }} aria-label="Link name" value={link.title} onChange={(event) => onChange({ ...link, title: event.target.value })} />
      <input className="consignment-input" style={{ flex: '2 1 240px' }} aria-label="Link goes to" list={listId} value={link.url} onChange={(event) => onChange({ ...link, url: event.target.value })} />
      <button className="consignment-btn secondary" type="button" onClick={onUp} aria-label="Move up">↑</button>
      <button className="consignment-btn secondary" type="button" onClick={onDown} aria-label="Move down">↓</button>
      <button className="consignment-btn secondary" type="button" onClick={onRemove}>Remove</button>
      {picking && <MenuPicturePanel link={link} onChange={onChange} onClose={() => setPicking(false)} />}
    </div>
  );
}

function ItemEditor({ item, index, count, onChange, onMove, onRemove, listId }) {
  const [open, setOpen] = useState(!item.title);
  const [picking, setPicking] = useState(false);
  const groups = item.children || [];
  const shopAll = item.url === '/collections/all' && (groups.length > 0 || typeof item.stock === 'boolean');
  const brands = item.brands ?? !/\bbooks?\b/i.test(item.title);
  const setGroups = (next) => onChange({ ...item, children: next });
  const where = !item.inDrawer ? 'Hidden' : groups.length ? 'In the ☰ menu' : "Won't show: add sub-links";
  return (
    <article style={box}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <strong>{item.title || 'New category'}</strong>
          <span className="consignment-approval-meta" style={{ marginLeft: 8, color: item.inDrawer && !groups.length ? '#991b1b' : undefined }}>{where}{groups.length ? ` · ${groups.reduce((sum, group) => sum + group.links.length, 0)} sub-links` : ''}</span>
        </div>
        <div style={row}>
          <button className="consignment-btn secondary" type="button" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up">↑</button>
          <button className="consignment-btn secondary" type="button" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move down">↓</button>
          <button className="consignment-btn secondary" type="button" onClick={() => setOpen(!open)}>{open ? 'Done' : 'Edit'}</button>
        </div>
      </div>
      {open && (
        <>
          <div style={{ ...row, alignItems: 'flex-end' }}>
            <MenuPictureButton link={item} open={picking} onClick={() => setPicking(!picking)} />
            <label style={{ flex: '1 1 180px' }}>Name
              <input className="consignment-input" value={item.title} onChange={(event) => onChange({ ...item, title: event.target.value })} />
            </label>
            <label style={{ flex: '2 1 260px' }}>Goes to
              <input className="consignment-input" list={listId} value={item.url} onChange={(event) => onChange({ ...item, url: event.target.value })} />
            </label>
            {picking && <MenuPicturePanel link={item} onChange={onChange} onClose={() => setPicking(false)} />}
          </div>
          <div style={row}>
            <label style={row}><input type="checkbox" checked={item.inDrawer} onChange={(event) => onChange({ ...item, inDrawer: event.target.checked })} /> Show in the ☰ menu (needs sub-links)</label>
            {shopAll && <label style={row}><input type="checkbox" checked={item.stock !== false} onChange={(event) => onChange({ ...item, stock: event.target.checked })} /> Show your collections, with pictures</label>}
            {item.collection && <label style={row}><input type="checkbox" checked={brands} onChange={(event) => onChange({ ...item, brands: event.target.checked })} /> Show brands</label>}
          </div>
          {item.collection && (
            <p className="consignment-approval-meta">Collection: {item.collection}. Hidden on the store while the collection has no items.</p>
          )}
          <strong>Sub-links</strong>
          {groups.map((group, groupIndex) => (group.auto === 'collections' ? (
            <p key={groupIndex} className="consignment-approval-meta" style={{ ...box, background: '#fafafa', margin: 0 }}>
              {`${group.heading}: ${group.links.map((link) => link.title).join(', ')}. The app fills this in by itself: every category in this menu with something in stock, in the same order.`}
            </p>
          ) : (
            <div key={groupIndex} style={{ ...box, background: '#fafafa' }}>
              <div style={row}>
                <label style={{ flex: '1 1 200px' }}>Heading (leave empty for a plain list)
                  <input className="consignment-input" value={group.heading} onChange={(event) => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, heading: event.target.value } : entry)))} />
                </label>
                <button className="consignment-btn secondary" type="button" onClick={() => setGroups(move(groups, groupIndex, -1))} aria-label="Move group up">↑</button>
                <button className="consignment-btn secondary" type="button" onClick={() => setGroups(move(groups, groupIndex, 1))} aria-label="Move group down">↓</button>
                <button className="consignment-btn secondary" type="button" onClick={() => setGroups(groups.filter((_, at) => at !== groupIndex))}>Remove group</button>
              </div>
              {group.links.map((link, linkIndex) => (
                <LinkFields
                  key={linkIndex}
                  link={link}
                  listId={listId}
                  onChange={(next) => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, links: entry.links.map((old, li) => (li === linkIndex ? next : old)) } : entry)))}
                  onRemove={() => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, links: entry.links.filter((_, li) => li !== linkIndex) } : entry)))}
                  onUp={() => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, links: move(entry.links, linkIndex, -1) } : entry)))}
                  onDown={() => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, links: move(entry.links, linkIndex, 1) } : entry)))}
                />
              ))}
              <div>
                <button className="consignment-btn secondary" type="button" onClick={() => setGroups(groups.map((entry, at) => (at === groupIndex ? { ...entry, links: [...entry.links, { title: '', url: '' }] } : entry)))}>Add link</button>
              </div>
            </div>
          )))}
          <div style={row}>
            <button className="consignment-btn secondary" type="button" onClick={() => setGroups([...groups, { heading: '', links: [{ title: '', url: '' }] }])}>Add group of sub-links</button>
            <button className="consignment-btn secondary" type="button" onClick={onRemove}>Remove from menu</button>
          </div>
        </>
      )}
    </article>
  );
}

function StoreMenuRoutePage() {
  const navigate = useNavigate();
  const data = useLoaderData();
  const fetcher = useFetcher();
  const [items, setItems] = useState(data.items);
  const [label, setLabel] = useState(data.label || '');
  const [changed, setChanged] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const busy = fetcher.state !== 'idle';
  useEffect(() => {
    if (fetcher.data?.ok && fetcher.data.items) { setItems(fetcher.data.items); setChanged(false); }
  }, [fetcher.data]);
  const update = (next) => { setItems(next); setChanged(true); };
  const submit = (intent) => {
    // Empty sub-link rows are dropped rather than refused.
    const clean = items.map((item) => ({
      ...item,
      children: (item.children || []).map((group) => ({ ...group, links: group.links.filter((link) => link.title.trim() || link.url.trim()) })).filter((group) => group.links.length),
    }));
    fetcher.submit({ intent, label, items: JSON.stringify(clean) }, { method: 'post' });
  };
  const listId = 'store-menu-pages';
  return (
    <div className="consignment">
      <Header eyebrow="Your store" title="Store menu" onBack={() => navigate('/app')} />
      <div className="consignment-body" style={{ display: 'grid', gap: 12 }}>
        <p className="consignment-approval-meta">
          These are the categories in the ☰ All categories menu. Change the order with the arrows and add sub-links under any category. Adding a category in Settings adds it here too. A category needs sub-links to show; one without them is marked "Won't show". The links across the top of your store, and the coloured strip above the logo (How it works, FAQ, Sell with us), are Shopify menus: Content, then Menus, "Top bar" and "Top links".
        </p>
        <p className="consignment-approval-meta">
          Every category and sub-link can have its own picture. Open a category, then press the square beside a link to upload a picture, choose one from your store, or have none.
        </p>
        <p className="consignment-approval-meta">
          The Type links are your products' own Shopify product types. A new type is added here by itself once a product in that category has it. For the links to narrow the list, your store needs the filters turned on: in Shopify's free Search & Discovery app, open Filters, choose Add filter, and add Product type.
          Brands come from Shopify the same way: they are your products' vendors, and need the Vendor filter. Each category has a Show brands box; it starts off for books.
        </p>
        <datalist id={listId}>
          {data.pages.map((page) => <option key={page.url} value={page.url}>{page.title}</option>)}
        </datalist>
        {fetcher.data?.message && (
          <p role="status" className="consignment-approval-meta" style={{ color: fetcher.data.ok ? '#14532d' : '#991b1b' }}>{fetcher.data.message}</p>
        )}
        <div className="settings-save-bar" style={{ ...row, padding: '8px 0' }}>
          <button className="consignment-btn primary" type="button" disabled={busy || !changed} onClick={() => submit('save')}>{busy ? 'Saving…' : 'Save menu'}</button>
          <button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => update([...items, { title: '', url: '', inBar: true, inDrawer: true, highlight: false, style: 'link', children: [] }])}>Add a category</button>
          <button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => submit('add-categories')}>Add missing categories</button>
          {confirmReset ? (
            <>
              <span className="consignment-approval-meta">Replace the whole menu with a fresh one from your categories?</span>
              <button className="consignment-btn primary" type="button" disabled={busy} onClick={() => { setConfirmReset(false); submit('reset'); }}>Yes, start over</button>
              <button className="consignment-btn secondary" type="button" onClick={() => setConfirmReset(false)}>Keep my menu</button>
            </>
          ) : (
            <button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => setConfirmReset(true)}>Start over</button>
          )}
        </div>
        <label style={{ display: 'grid', gap: 4, maxWidth: 360 }}>Name of the ☰ menu button (empty: All categories)
          <input className="consignment-input" maxLength={40} value={label} onChange={(event) => { setLabel(event.target.value); setChanged(true); }} />
        </label>
        {items.map((item, index) => (
          <ItemEditor
            key={index}
            item={item}
            index={index}
            count={items.length}
            listId={listId}
            onChange={(next) => update(items.map((old, at) => (at === index ? next : old)))}
            onMove={(by) => update(move(items, index, by))}
            onRemove={() => update(items.filter((_, at) => at !== index))}
          />
        ))}
      </div>
    </div>
  );
}

export default function StoreMenuRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Your store" />;
  return <StoreMenuRoutePage />;
}
