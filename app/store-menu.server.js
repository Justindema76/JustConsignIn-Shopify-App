// The store's top menu and "All categories" drawer, set from the app.
//
// The whole menu lives in one app record (metaobject jci_menu, handle
// "main") that the storefront can read; the theme draws the bar and the
// drawer from it. A new store gets a full menu built from its categories,
// and adding or removing a category in Settings updates the menu.

import { categoryHandle } from './category-collections.server.js';

const TYPE = 'jci_menu';
const HANDLE = 'main';
const MAX_ITEMS = 60;
const MAX_GROUPS = 12;
const MAX_LINKS = 40;

export class MenuError extends Error {}

const DEFINITION_QUERY = `#graphql
  query MenuDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id access { storefront } } }
`;
const CREATE_DEFINITION = `#graphql
  mutation CreateMenuDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;
const UPDATE_DEFINITION = `#graphql
  mutation OpenMenuDefinition($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
    metaobjectDefinitionUpdate(id: $id, definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;
const READ_QUERY = `#graphql
  query StoreMenu($handle: MetaobjectHandleInput!) {
    metaobjectByHandle(handle: $handle) { id updatedAt field(key: "items") { value } }
  }
`;
const UPSERT = `#graphql
  mutation SaveStoreMenu($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id }
      userErrors { field message }
    }
  }
`;

async function graphql(admin, query, variables = {}) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

const ready = new Set();
async function ensureDefinition(admin, shop) {
  const key = shop || 'shop';
  if (ready.has(key)) return;
  const found = (await graphql(admin, DEFINITION_QUERY, { type: TYPE })).metaobjectDefinitionByType;
  if (!found) {
    const data = await graphql(admin, CREATE_DEFINITION, {
      definition: {
        type: TYPE,
        name: 'Store menu',
        access: { storefront: 'PUBLIC_READ' },
        fieldDefinitions: [{ key: 'items', name: 'Menu items', type: 'json' }],
      },
    });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  } else if (found.access?.storefront !== 'PUBLIC_READ') {
    await graphql(admin, UPDATE_DEFINITION, { id: found.id, definition: { access: { storefront: 'PUBLIC_READ' } } });
  }
  ready.add(key);
}

// --- Cleaning (exported for tests) -------------------------------------------

function text(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Links are store paths (/collections/shoes) or full web addresses.
export function cleanUrl(value) {
  const url = text(value, 500);
  if (!url) return '';
  if (/^\/(?!\/)/.test(url)) return url;
  if (/^https?:\/\/[^\s]+$/i.test(url)) return url;
  return '';
}

function cleanLink(link) {
  const title = text(link?.title, 80);
  const url = cleanUrl(link?.url);
  return title && url ? { title, url } : null;
}

export function cleanMenu(items) {
  if (!Array.isArray(items)) throw new MenuError('The menu could not be read.');
  const clean = [];
  for (const raw of items.slice(0, MAX_ITEMS)) {
    const title = text(raw?.title, 60);
    if (!title) continue;
    const url = cleanUrl(raw?.url);
    const children = (Array.isArray(raw?.children) ? raw.children : []).slice(0, MAX_GROUPS)
      .map((group) => ({
        heading: text(group?.heading, 60),
        links: (Array.isArray(group?.links) ? group.links : []).slice(0, MAX_LINKS).map(cleanLink).filter(Boolean),
      }))
      .filter((group) => group.links.length);
    if (!url && !children.length) throw new MenuError(`"${title}" needs a link (for example a page in your store).`);
    const item = {
      title,
      url,
      inBar: raw?.inBar !== false,
      inDrawer: raw?.inDrawer !== false,
      highlight: raw?.highlight === true,
      style: raw?.style === 'button' ? 'button' : 'link',
      children,
    };
    const collection = text(raw?.collection, 120).toLowerCase();
    if (/^[a-z0-9][a-z0-9-]*$/.test(collection)) item.collection = collection;
    const allLabel = text(raw?.allLabel, 60);
    if (allLabel) item.allLabel = allLabel;
    if (raw?.source === 'category') item.source = 'category';
    clean.push(item);
  }
  return clean;
}

// --- Default menu, built from the store's categories --------------------------

function shopByGroup(base) {
  const join = base.includes('?') ? '&' : '?';
  return {
    heading: 'Shop by',
    links: [
      { title: 'New arrivals', url: `${base}${join}sort_by=created-descending` },
      { title: 'Under $250', url: `${base}${join}filter.v.price.lte=250` },
      { title: 'Under $500', url: `${base}${join}filter.v.price.lte=500` },
    ],
  };
}

export function categoryItem(name) {
  const handle = categoryHandle(name);
  const url = `/collections/${handle}`;
  return {
    title: name,
    url,
    collection: handle,
    inBar: true,
    inDrawer: true,
    highlight: false,
    style: 'link',
    allLabel: `Shop all ${name.toLowerCase()}`,
    children: [shopByGroup(url)],
    source: 'category',
  };
}

export function defaultMenu(categories = []) {
  return [
    {
      title: 'Shop all', url: '/collections/all', inBar: false, inDrawer: true, highlight: false, style: 'link',
      children: [{ heading: '', links: [
        { title: 'All items', url: '/collections/all' },
        { title: 'New arrivals', url: '/collections/all?sort_by=created-descending' },
        { title: 'Under $250', url: '/collections/all?filter.v.price.lte=250' },
        { title: 'Under $500', url: '/collections/all?filter.v.price.lte=500' },
      ] }],
    },
    ...categories.map(categoryItem),
    { title: 'Deals', url: '/collections/all?sort_by=price-ascending', inBar: true, inDrawer: false, highlight: true, style: 'link', children: [] },
    { title: 'My account', url: '/account', inBar: false, inDrawer: true, highlight: false, style: 'link', children: [] },
    { title: 'Sell with us', url: '/apps/sell', inBar: false, inDrawer: true, highlight: false, style: 'button', children: [] },
  ];
}

// Adds new categories (before the first non-category link after them) and
// drops categories the app added that are no longer in the list. Items the
// owner added or changed by hand stay.
export function syncCategories(items, categories = []) {
  const wanted = new Map(categories.map((name) => [categoryHandle(name), name]));
  const kept = items.filter((item) => item.source !== 'category' || wanted.has(item.collection));
  const have = new Set(kept.map((item) => item.collection).filter(Boolean));
  const missing = [...wanted.entries()].filter(([handle]) => !have.has(handle)).map(([, name]) => categoryItem(name));
  if (!missing.length) return kept;
  let at = -1;
  kept.forEach((item, index) => { if (item.collection) at = index; });
  if (at === -1) at = kept.findIndex((item) => item.title === 'Shop all');
  kept.splice(at + 1, 0, ...missing);
  return kept;
}

// --- Read and save --------------------------------------------------------

export async function loadStoreMenu(admin, shop) {
  await ensureDefinition(admin, shop);
  const data = await graphql(admin, READ_QUERY, { handle: { type: TYPE, handle: HANDLE } });
  const record = data.metaobjectByHandle;
  if (!record) return { exists: false, items: [] };
  let items = [];
  try { items = JSON.parse(record.field?.value || '[]'); } catch { items = []; }
  return { exists: true, items: Array.isArray(items) ? items : [], updatedAt: record.updatedAt };
}

export async function saveStoreMenu(admin, items, shop) {
  await ensureDefinition(admin, shop);
  const clean = cleanMenu(items);
  const data = await graphql(admin, UPSERT, {
    handle: { type: TYPE, handle: HANDLE },
    metaobject: { fields: [{ key: 'items', value: JSON.stringify(clean) }] },
  });
  const errors = data.metaobjectUpsert?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  return clean;
}

// Makes sure the store has a menu; a new store gets one from its categories.
export async function ensureStoreMenu(admin, categories, shop) {
  const current = await loadStoreMenu(admin, shop);
  if (current.exists && current.items.length) return current.items;
  return saveStoreMenu(admin, defaultMenu(categories), shop);
}

// After the category list changes in Settings.
export async function syncStoreMenu(admin, categories, shop) {
  const current = await loadStoreMenu(admin, shop);
  const items = current.exists && current.items.length ? syncCategories(current.items, categories) : defaultMenu(categories);
  return saveStoreMenu(admin, items, shop);
}
