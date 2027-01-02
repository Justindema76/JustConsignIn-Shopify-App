// The store's top menu and "All categories" drawer, set from the app.
//
// The whole menu lives in one app record (metaobject jci_menu, handle
// "main") that the storefront can read; the theme draws the bar and the
// drawer from it. A new store gets a full menu built from its categories,
// and adding or removing a category in Settings updates the menu.

import { categoryHandle } from './category-collections.server.js';
import { AGE_GROUPS, ITEM_TYPES, WITH_AGE, WITH_FOR, guessKind, kindOf } from './lib/recordDetails.js';

const TYPE = 'jci_menu';
const HANDLE = 'main';
const MAX_ITEMS = 60;
const MAX_GROUPS = 12;
const MAX_LINKS = 40;

export class MenuError extends Error {}

const DEFINITION_QUERY = `#graphql
  query MenuDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id access { storefront } fieldDefinitions { key } } }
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
    metaobjectByHandle(handle: $handle) { id updatedAt field(key: "items") { value } label: field(key: "button_label") { value } }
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

// What the button that opens the menu says; empty: the theme's own words.
const LABEL_FIELD = { key: 'button_label', name: 'Menu button name', type: 'single_line_text_field' };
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
        fieldDefinitions: [{ key: 'items', name: 'Menu items', type: 'json' }, LABEL_FIELD],
      },
    });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  } else {
    const definition = {
      ...(found.access?.storefront !== 'PUBLIC_READ' ? { access: { storefront: 'PUBLIC_READ' } } : {}),
      ...(found.fieldDefinitions && !found.fieldDefinitions.some((field) => field.key === LABEL_FIELD.key) ? { fieldDefinitions: [{ create: LABEL_FIELD }] } : {}),
    };
    if (Object.keys(definition).length) {
      const data = await graphql(admin, UPDATE_DEFINITION, { id: found.id, definition });
      const errors = (data.metaobjectDefinitionUpdate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
    }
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

// The picture on a link. image: one the owner picked (from the store's own
// Files), or with autoImage one the app filled in. noImage: they want none. Neither: the theme shows a photo of one
// of the store's items.
function cleanPicture(link) {
  const image = text(link?.image, 500);
  if (/^https:\/\/cdn\.shopify\.com\/[^\s"'<>]+$/.test(image)) return { image, ...(link?.autoImage === true ? { autoImage: true } : {}) };
  return link?.noImage === true ? { noImage: true } : {};
}

function cleanLink(link) {
  const title = text(link?.title, 80);
  const url = cleanUrl(link?.url);
  return title && url ? { title, url, ...cleanPicture(link) } : null;
}

// Starting the menu over keeps the pictures the owner picked.
export function keepPictures(items, before = []) {
  const picked = new Map();
  const note = (link) => {
    const picture = cleanPicture(link);
    if (link?.url && Object.keys(picture).length) picked.set(link.url, picture);
  };
  before.forEach((item) => { (item.children || []).forEach((group) => (group.links || []).forEach(note)); });
  const own = new Map(before.filter((item) => item?.url).map((item) => [item.url, cleanPicture(item)]));
  return items.map((item) => ({
    ...item,
    ...own.get(item.url),
    children: (item.children || []).map((group) => ({ ...group, links: group.links.map((link) => ({ ...link, ...picked.get(link.url) })) })),
  }));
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
        ...(group?.auto === 'collections' ? { auto: 'collections' } : {}),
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
      ...cleanPicture(raw),
      children,
    };
    const collection = text(raw?.collection, 120).toLowerCase();
    if (/^[a-z0-9][a-z0-9-]*$/.test(collection)) item.collection = collection;
    const allLabel = text(raw?.allLabel, 60);
    if (allLabel) item.allLabel = allLabel;
    if (typeof raw?.stock === 'boolean') item.stock = raw.stock;
    if (typeof raw?.brands === 'boolean') item.brands = raw.brands;
    if (raw?.source === 'category') item.source = 'category';
    if (Array.isArray(raw?.seenBrands)) item.seenBrands = raw.seenBrands.map((brand) => text(brand, 80).toLowerCase()).filter(Boolean).slice(0, 500);
    if (Array.isArray(raw?.seenTypes)) item.seenTypes = raw.seenTypes.map((type) => text(type, 80).toLowerCase()).filter(Boolean).slice(0, 500);
    clean.push(item);
  }
  return clean;
}

// --- Default menu, built from the store's categories --------------------------

function q(value) {
  return encodeURIComponent(value).replace(/\(/g, '%28').replace(/\)/g, '%29');
}

// Shopify's own Product type filter.
const TYPE_FILTER = 'filter.p.product_type=';
const OLD_TYPE_FILTER = 'filter.p.m.item.item_type=';

function typeLink(base, type) {
  return { title: type, url: `${base}?${TYPE_FILTER}${q(type)}` };
}

// Menus saved before Type was Shopify's Product type.
export function updateTypeLinks(items) {
  let outdated = false;
  const fix = (url) => {
    if (!String(url || '').includes(OLD_TYPE_FILTER)) return url;
    outdated = true;
    return url.replaceAll(OLD_TYPE_FILTER, TYPE_FILTER);
  };
  const next = (Array.isArray(items) ? items : []).map((item) => ({
    ...item,
    url: fix(item.url),
    children: (item.children || []).map((group) => ({ ...group, links: (group.links || []).map((link) => ({ ...link, url: fix(link.url) })) })),
  }));
  return { items: next, outdated };
}

// Adds types products have ([{ handle, type }], handle: the category's
// collection) to that category's Type links. A type is only ever added once,
// so one the owner takes out stays out. Null when nothing is new.
export function addMenuTypes(items, types = []) {
  let changed = false;
  const next = items.map((item) => {
    if (!item.collection) return item;
    const wanted = types.filter((entry) => entry.handle === item.collection).map((entry) => text(entry.type, 80));
    const groups = (item.children || []).map((group) => ({ ...group, links: [...group.links] }));
    let group = groups.find((entry) => entry.links.some((link) => link.url.includes(TYPE_FILTER)));
    const seen = new Set([
      ...(item.seenTypes || []),
      ...(group?.links || []).map((link) => link.title.toLowerCase()),
    ]);
    let added = false;
    for (const type of wanted.sort((a, b) => a.localeCompare(b))) {
      if (!type || seen.has(type.toLowerCase())) continue;
      if (!group) {
        if (groups.length >= MAX_GROUPS) break;
        group = { heading: 'Type', links: [] };
        groups.unshift(group);
      }
      if (group.links.length >= MAX_LINKS) break;
      const last = group.links.at(-1);
      const at = last && /^other\b/i.test(last.title) ? group.links.length - 1 : group.links.length;
      group.links.splice(at, 0, typeLink(item.url || `/collections/${item.collection}`, type));
      seen.add(type.toLowerCase());
      added = true;
    }
    if (!added) return item;
    changed = true;
    return { ...item, children: groups, seenTypes: [...seen] };
  });
  return changed ? next : null;
}

// The same for brands, Shopify's vendors ([{ handle, brand }], most items
// first, with a photo of one): their own group in each category, above "Shop
// by". A category's "Show brands" box turns them off; on books, where the
// brand is only the publisher, they are off until the owner turns them on.
const BRAND_FILTER = 'filter.p.vendor=';
export function showsBrands(item) {
  return item?.brands ?? guessKind(item?.title) !== 'books';
}
const onlyBrands = (group) => group.links?.length > 0 && group.links.every((link) => link.url.includes(BRAND_FILTER));
export function addMenuBrands(items, brands = []) {
  let changed = false;
  const next = items.map((item) => {
    if (!item.collection) return item;
    if (!showsBrands(item)) {
      const children = (item.children || []).filter((group) => !onlyBrands(group));
      if (children.length === (item.children || []).length && !item.seenBrands) return item;
      changed = true;
      const rest = { ...item, children };
      delete rest.seenBrands;
      return rest;
    }
    const base = (item.url || `/collections/${item.collection}`).split('?')[0];
    const groups = (item.children || []).map((group) => ({ ...group, links: [...group.links] }));
    let group = groups.find((entry) => entry.links.some((link) => link.url.includes(BRAND_FILTER)));
    const seen = new Set([...(item.seenBrands || []), ...(group?.links || []).map((link) => link.title.toLowerCase())]);
    let added = false;
    for (const entry of brands) {
      const brand = text(entry.brand, 80);
      if (entry.handle !== item.collection || !brand) continue;
      const at = group ? group.links.findIndex((link) => link.url.includes(BRAND_FILTER) && link.title.toLowerCase() === brand.toLowerCase()) : -1;
      const now = group?.links[at];
      if (now && entry.image && !now.noImage && (!now.image || now.autoImage) && now.image !== entry.image) {
        group.links[at] = { ...now, image: entry.image, autoImage: true };
        added = true;
      }
      if (seen.has(brand.toLowerCase())) continue;
      if (!group) {
        if (groups.length >= MAX_GROUPS) break;
        group = { heading: 'Brands', links: [] };
        const at = groups.findIndex((each) => each.heading.toLowerCase() === 'shop by');
        groups.splice(at === -1 ? groups.length : at, 0, group);
      }
      if (group.links.length >= MAX_LINKS) break;
      group.links.push({ title: brand, url: `${base}?${BRAND_FILTER}${q(brand)}`, ...(entry.image ? { image: entry.image, autoImage: true } : {}) });
      seen.add(brand.toLowerCase());
      added = true;
    }
    if (!added) return item;
    changed = true;
    return { ...item, children: groups, seenBrands: [...seen] };
  });
  return changed ? next : null;
}

// "Shop all" shows the store's collections: every category in the menu with
// something in stock, each with a picture, kept up to date by the app until
// the owner unticks the box. It takes the place of the plain links it used to
// have. inStock: Map of category collection -> picture of an item in it;
// known: the store's own categories (handles) that may have nothing left.
// Null when nothing changes.
const PLAIN_SHOP_ALL = ['all items', 'new arrivals', 'under $250', 'under $500', 'like new'];
export const isShopAll = (item) => item?.url === '/collections/all' && (item.children?.length > 0 || typeof item.stock === 'boolean');

export function fillCollections(items, inStock = new Map(), known = []) {
  const at = items.findIndex(isShopAll);
  if (at === -1) return null;
  const item = items[at];
  const links = items
    .filter((entry) => entry.collection && entry.inDrawer !== false && (inStock.has(entry.collection) || !known.includes(entry.collection)))
    .map((entry) => {
      const own = cleanPicture(entry);
      const image = inStock.get(entry.collection);
      return { title: entry.title, url: entry.url || `/collections/${entry.collection}`, ...(own.image || own.noImage ? own : image ? { image, autoImage: true } : {}) };
    });
  let children = item.children || [];
  let stock = item.stock;
  if (stock === undefined) {
    if (!links.length) return null;
    stock = true;
    children = children.filter((group) => !group.links.every((link) => PLAIN_SHOP_ALL.includes(link.title.toLowerCase()) && link.url.startsWith('/collections/all')));
  }
  const place = Math.max(0, children.findIndex((group) => group.auto === 'collections'));
  children = children.filter((group) => group.auto !== 'collections');
  if (stock && links.length) children.splice(place, 0, { heading: 'Collections', auto: 'collections', links });
  // With nothing else left, the plain links come back.
  if (!children.length) children = defaultMenu()[0].children;
  const next = cleanMenu(items.map((entry, index) => (index === at ? { ...item, stock, children } : entry)));
  return JSON.stringify(next) === JSON.stringify(cleanMenu(items)) ? null : next;
}

function filterGroup(heading, base, field, values) {
  return { heading, links: values.map((value) => ({ title: value, url: `${base}?filter.p.m.item.${field}=${q(value)}` })) };
}

function shopByGroup(base) {
  const join = base.includes('?') ? '&' : '?';
  return {
    heading: 'Shop by',
    links: [
      { title: 'New arrivals', url: `${base}${join}sort_by=created-descending` },
      { title: 'Under $250', url: `${base}${join}filter.v.price.lte=250` },
      { title: 'Under $500', url: `${base}${join}filter.v.price.lte=500` },
      { title: 'Like new', url: `${base}${join}filter.p.m.item.condition=Like%20new` },
    ],
  };
}

const WITH_SPORT = ['memorabilia', 'cards'];
const WITH_SIGNED = ['memorabilia', 'cards', 'collectibles'];
const SPORTS = ['Hockey', 'Baseball', 'Football', 'Basketball', 'Soccer'];

// The sub-links match what sellers and the store fill in on each item
// (type, age, who it's for, sport, signed), so every link finds items.
export function categoryGroups(kind, base) {
  const groups = [];
  if (kind !== 'other' && ITEM_TYPES[kind]) groups.push({ heading: 'Type', links: ITEM_TYPES[kind].map((type) => typeLink(base, type)) });
  if (WITH_AGE.includes(kind)) groups.push(filterGroup('Age', base, 'age_group', AGE_GROUPS.filter((age) => age !== 'All ages')));
  if (WITH_FOR.includes(kind)) groups.push(filterGroup('For', base, 'department', ['Men', 'Women', 'Unisex']));
  if (WITH_SPORT.includes(kind)) groups.push(filterGroup('Sport', base, 'sport', SPORTS));
  if (WITH_SIGNED.includes(kind)) groups.push({ heading: 'Signed', links: [{ title: 'Signed items', url: `${base}?filter.p.m.item.signed=Yes` }] });
  groups.push(shopByGroup(base));
  return groups;
}

function categoryEntry(category) {
  const name = typeof category === 'string' ? category : category?.name;
  const kind = kindOf((typeof category === 'object' && category?.kind) || guessKind(name));
  return { name: String(name || '').trim(), kind };
}

export function categoryItem(category) {
  const { name, kind } = categoryEntry(category);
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
    children: categoryGroups(kind, url),
    source: 'category',
  };
}

// Links to store pages (/pages/...) are hidden by the theme when the store
// has no such page, so a new store never shows a broken link.
export function defaultMenu(categories = []) {
  const plain = (title, url) => ({ title, url, inBar: false, inDrawer: true, highlight: false, style: 'link', children: [] });
  return [
    {
      title: 'Shop all', url: '/collections/all', inBar: false, inDrawer: true, highlight: false, style: 'link', allLabel: 'Shop all items',
      children: [{ heading: 'Shop', links: [
        { title: 'All items', url: '/collections/all' },
        { title: 'New arrivals', url: '/collections/all?sort_by=created-descending' },
        { title: 'Under $250', url: '/collections/all?filter.v.price.lte=250' },
        { title: 'Under $500', url: '/collections/all?filter.v.price.lte=500' },
        { title: 'Like new', url: '/collections/all?filter.p.m.item.condition=Like%20new' },
      ] }],
    },
    ...categories.map(categoryItem).filter((item) => item.title),
    { title: 'Deals', url: '/collections/all?sort_by=price-ascending', inBar: true, inDrawer: false, highlight: true, style: 'link', children: [] },
    plain('Under $250', '/collections/all?filter.v.price.lte=250'),
    plain('My account', '/account'),
    plain('How it works', '/pages/how-it-works'),
    plain('FAQ', '/pages/faq'),
    plain('Sell with us', '/apps/sell'),
    { ...plain('Consign with us', '/pages/consign'), style: 'button' },
  ];
}

// Adds new categories (before the first non-category link after them) and
// drops categories the app added that are no longer in the list. Items the
// owner added or changed by hand stay.
export function syncCategories(items, categories = []) {
  const wanted = new Map(categories.map((category) => [categoryHandle(categoryEntry(category).name), category]));
  const kept = items.filter((item) => item.source !== 'category' || wanted.has(item.collection));
  const have = new Set(kept.map((item) => item.collection).filter(Boolean));
  const missing = [...wanted.entries()].filter(([handle]) => !have.has(handle)).map(([, category]) => categoryItem(category));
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
  if (!record) return { exists: false, items: [], label: '' };
  let items = [];
  try { items = JSON.parse(record.field?.value || '[]'); } catch { items = []; }
  const current = updateTypeLinks(items);
  return { exists: true, items: current.items, outdated: current.outdated, label: record.label?.value || '', updatedAt: record.updatedAt };
}

// label: leave it out to keep the one saved.
export async function saveStoreMenu(admin, items, shop, label) {
  await ensureDefinition(admin, shop);
  const clean = cleanMenu(items);
  const data = await graphql(admin, UPSERT, {
    handle: { type: TYPE, handle: HANDLE },
    metaobject: { fields: [{ key: 'items', value: JSON.stringify(clean) }, ...(label === undefined ? [] : [{ key: LABEL_FIELD.key, value: text(label, 40) }])] },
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
