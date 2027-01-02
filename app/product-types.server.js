// The Type of a product is Shopify's own Product type. This keeps the store
// menu's Type links in step with the types products really have, and moves
// types saved by older versions of the app into Product type, once. Brands,
// Shopify's vendors, go into the menu the same way.
import { typeName, sameText } from './lib/recordDetails.js';
import { categoryHandle } from './category-collections.server.js';
import { STOCK_ITEMS, addMenuBrands, addMenuTypes, dropFromMenu, fillStock, loadStoreMenu, saveStoreMenu } from './store-menu.server.js';

const MARK = { namespace: 'jci_app', key: 'product_types_copied', value: 'v1' };
const CHECK_QUERY = `#graphql
  query ProductTypesCopied { shop { id name metafield(namespace: "jci_app", key: "product_types_copied") { value } } }
`;
const MARK_MUTATION = `#graphql
  mutation MarkProductTypesCopied($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) { userErrors { field message } }
  }
`;
const TYPES_QUERY = `#graphql
  query StoreProductTypes { productTypes(first: 1000) { nodes } }
`;
const BRANDS_QUERY = `#graphql
  query StoreBrands { shop { name } productVendors(first: 1000) { nodes } }
`;
const PRODUCTS_QUERY = `#graphql
  query ProductTypesInUse($after: String) {
    products(first: 100, after: $after) {
      nodes {
        id
        title
        handle
        createdAt
        publishedAt
        isGiftCard
        featuredMedia { preview { image { url } } }
        productType
        vendor
        status
        tracksInventory
        totalInventory
        tags
        category: metafield(namespace: "item", key: "category") { value }
        itemType: metafield(namespace: "item", key: "item_type") { value }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const SMART_QUERY = `#graphql
  query CollectionsByType($after: String) {
    collections(first: 100, after: $after, query: "collection_type:smart") {
      nodes { ruleSet { rules { column condition } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const SET_TYPE = `#graphql
  mutation SetProductType($product: ProductUpdateInput!) {
    productUpdate(product: $product) { product { id } userErrors { field message } }
  }
`;

async function graphql(admin, query, variables = {}) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

// The types the store's products have. The app writes the category's name on
// products without a type, so those are left out.
export async function storeProductTypes(admin, categories = []) {
  const data = await graphql(admin, TYPES_QUERY);
  return (data.productTypes?.nodes || [])
    .map((type) => String(type || '').trim())
    .filter((type) => type && !categories.some((category) => sameText(category.name, type)));
}

// A product without a brand carries the store's or the seller's name, or
// "Consignment", as its vendor. Those are not brands.
export function shopifyBrand(vendor, names = []) {
  const brand = String(vendor || '').trim();
  return !brand || ['Unbranded', 'Consignment', ...names].some((name) => name && sameText(brand, name)) ? '' : brand;
}

// The brands (vendors) saved in Shopify.
export async function storeBrands(admin) {
  const data = await graphql(admin, BRANDS_QUERY);
  return (data.productVendors?.nodes || []).map((vendor) => shopifyBrand(vendor, [data.shop?.name])).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

// The type a product should get from its saved item type, or '' to leave it
// alone. Only an empty type or a category's name is replaced: a type someone
// typed in Shopify stays as they typed it.
export function typeToCopy(product, categories = [], usedByCollections = []) {
  const wanted = String(product.itemType?.value || '').trim();
  const now = String(product.productType || '').trim();
  const category = String(product.category?.value || '').trim();
  if (!wanted || sameText(wanted, now) || sameText(wanted, category)) return '';
  // An automated collection is filled by this type: changing it would take
  // the product out of that collection.
  if (now && usedByCollections.some((condition) => now.toLowerCase().includes(condition) || condition.includes(now.toLowerCase()))) return '';
  const plain = !typeName(now, category) || categories.some((entry) => sameText(entry.name, now));
  return plain ? wanted : '';
}

async function pages(admin, query, field, each, limit) {
  let after = null;
  for (let page = 0; page < limit; page += 1) {
    const connection = (await graphql(admin, query, { after }))[field];
    await each(connection?.nodes || []);
    if (!connection?.pageInfo?.hasNextPage) return true;
    after = connection.pageInfo.endCursor;
  }
  return false;
}

// One product was just saved with this type and brand: list them in the menu.
const shown = new Set();
export async function showTypeInMenu(admin, category, type, shop, vendor = '') {
  try {
    const name = typeName(type, category);
    let brand = shopifyBrand(vendor);
    const key = `${shop || 'shop'}|${categoryHandle(category)}|${name.toLowerCase()}|${brand.toLowerCase()}`;
    if ((!name && !brand) || !category || shown.has(key)) return;
    const current = await loadStoreMenu(admin, shop);
    if (!current.exists) return;
    if (brand) brand = shopifyBrand(brand, [(await graphql(admin, CHECK_QUERY)).shop?.name]);
    const handle = categoryHandle(category);
    const typed = addMenuTypes(current.items, name ? [{ handle, type: name }] : []);
    const items = addMenuBrands(typed || current.items, brand ? [{ handle, brand }] : []) || typed;
    if (items) await saveStoreMenu(admin, items, shop);
    shown.add(key);
  } catch (error) {
    console.warn('Could not add the type to the store menu', error?.message);
  }
}

const PAUSE = 5 * 60 * 1000;
const lastRun = new Map();

// Runs in the background when the app is opened, at most every five minutes:
// picks up types and brands given in Shopify itself, and copies old types
// over the first time.
export async function keepProductTypes(admin, categories = [], shop, sellers = [], now = false) {
  const key = shop || 'shop';
  if (!now && Date.now() - (lastRun.get(key) || 0) < PAUSE) return { skipped: true };
  lastRun.set(key, Date.now());
  try {
    const check = await graphql(admin, CHECK_QUERY);
    const copied = check.shop?.metafield?.value === MARK.value;
    const used = [];
    if (!copied) {
      await pages(admin, SMART_QUERY, 'collections', (nodes) => {
        for (const node of nodes) for (const rule of node.ruleSet?.rules || []) if (rule.column === 'TYPE' && rule.condition) used.push(rule.condition.toLowerCase());
      }, 50);
    }
    const found = new Map();
    const brands = new Map();
    let newest = [];
    let changed = 0;
    let failed = 0;
    const complete = await pages(admin, PRODUCTS_QUERY, 'products', async (nodes) => {
      for (const product of nodes) {
        let type = product.productType;
        const next = copied ? '' : typeToCopy(product, categories, used);
        if (next) {
          const result = await graphql(admin, SET_TYPE, { product: { id: product.id, productType: next } }).catch((error) => ({ productUpdate: { userErrors: [error] } }));
          if (result.productUpdate?.userErrors?.length) failed += 1;
          else { type = next; changed += 1; }
        }
        // Only brands shoppers can buy now; the store can't check big categories.
        const forSale = (product.status || 'ACTIVE') === 'ACTIVE' && (product.tracksInventory === false || (product.totalInventory ?? 1) > 0);
        const image = product.featuredMedia?.preview?.image?.url || '';
        if (forSale && product.publishedAt && product.handle && !product.isGiftCard) newest.push({ id: product.id, title: product.title, handle: product.handle, image, at: product.createdAt || '' });
        const brand = forSale && shopifyBrand(product.vendor, [check.shop?.name, String(shop || '').split('.')[0], ...sellers]);
        for (const { name } of brand ? categories : []) {
          if (!(product.tags || []).some((tag) => sameText(tag, name))) continue;
          const handle = categoryHandle(name);
          const entry = brands.get(`${handle}|${brand.toLowerCase()}`) || { handle, brand, count: 0 };
          entry.count += 1;
          entry.image ||= image;
          brands.set(`${handle}|${brand.toLowerCase()}`, entry);
        }
        for (const { name } of categories) {
          if (!typeName(type, name) || categories.some((entry) => sameText(entry.name, type))) continue;
          if (!(product.tags || []).some((tag) => sameText(tag, name))) continue;
          const handle = categoryHandle(name);
          found.set(`${handle}|${type.toLowerCase()}`, { handle, type });
        }
      }
      newest = newest.sort((a, b) => b.at.localeCompare(a.at)).slice(0, STOCK_ITEMS);
    }, 200);
    if (!copied && complete && !failed) {
      await graphql(admin, MARK_MUTATION, {
        metafields: [{ ownerId: check.shop.id, namespace: MARK.namespace, key: MARK.key, type: 'single_line_text_field', value: MARK.value }],
      });
    }
    const current = await loadStoreMenu(admin, shop);
    if (current.exists) {
      const typed = addMenuTypes(current.items, [...found.values()]);
      const ranked = [...brands.values()].sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
      const branded = addMenuBrands(typed || current.items, ranked) || typed;
      const items = fillStock(branded || current.items, newest) || branded;
      if (items || current.outdated) await saveStoreMenu(admin, items || current.items, shop);
    }
    if (changed) console.log(`Product types copied to ${changed} products`);
    return { changed, failed, types: found.size };
  } catch (error) {
    console.warn('Could not bring product types up to date', error?.message);
    return { error: error?.message };
  }
}

const STOCK_QUERY = `#graphql
  query SoldOut($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id status tracksInventory totalInventory } } }
`;

// After an order: items that sold out leave the store menu.
export async function takeSoldOutOfMenu(admin, shop, productIds) {
  const ids = [...new Set(productIds.filter(Boolean).map((id) => `gid://shopify/Product/${id}`))];
  if (!ids.length) return;
  try {
    const data = await graphql(admin, STOCK_QUERY, { ids });
    const left = new Set((data.nodes || []).filter((node) => node?.status === 'ACTIVE' && (node.tracksInventory === false || node.totalInventory > 0)).map((node) => node.id));
    const gone = ids.filter((id) => !left.has(id));
    if (gone.length) await dropFromMenu(admin, shop, gone);
  } catch (error) {
    console.warn('Could not take sold items out of the store menu', error?.message);
  }
}
