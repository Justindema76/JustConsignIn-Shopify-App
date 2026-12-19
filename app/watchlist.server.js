// Shoppers' watch lists: the items a signed-in customer has hearted.
// Kept in the app's own records (one metaobject per customer), so no
// customer permissions are needed. Never shown to anyone but that customer.

const TYPE = 'jci_watchlist';
const MAX_ITEMS = 100;

const DEFINITION_QUERY = `#graphql
  query WatchlistDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id } }
`;

const CREATE_DEFINITION = `#graphql
  mutation CreateWatchlistDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;

const READ_QUERY = `#graphql
  query Watchlist($handle: MetaobjectHandleInput!) {
    metaobjectByHandle(handle: $handle) {
      id
      field(key: "products") { value }
    }
  }
`;

const UPSERT_MUTATION = `#graphql
  mutation SaveWatchlist($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id }
      userErrors { field message }
    }
  }
`;

const PRODUCTS_QUERY = `#graphql
  query WatchedProducts($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        title
        handle
        status
        totalInventory
        vendor
        featuredMedia { preview { image { url altText } } }
        priceRangeV2 { minVariantPrice { amount currencyCode } }
      }
    }
  }
`;

export class WatchlistError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

const ready = new Set();
async function ensureDefinition(admin, shop) {
  const key = shop || 'shop';
  if (ready.has(key)) return;
  const found = await graphql(admin, DEFINITION_QUERY, { type: TYPE });
  if (!found.metaobjectDefinitionByType) {
    const data = await graphql(admin, CREATE_DEFINITION, {
      definition: {
        type: TYPE,
        name: 'Shopper watch list',
        fieldDefinitions: [
          { key: 'customer_id', name: 'Customer', type: 'single_line_text_field' },
          { key: 'products', name: 'Watched items', type: 'list.product_reference' },
        ],
      },
    });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  }
  ready.add(key);
}

export function customerNumber(value) {
  const id = String(value || '').trim();
  return /^\d{1,20}$/.test(id) ? id : '';
}

export function productGid(value) {
  const text = String(value || '').trim();
  if (/^\d{1,20}$/.test(text)) return `gid://shopify/Product/${text}`;
  return /^gid:\/\/shopify\/Product\/\d{1,20}$/.test(text) ? text : '';
}

function handleFor(customerId) {
  return { type: TYPE, handle: `customer-${customerId}` };
}

export function parseProductList(value) {
  try {
    const list = JSON.parse(value || '[]');
    return Array.isArray(list) ? list.filter((entry) => productGid(entry)) : [];
  } catch {
    return [];
  }
}

export async function getWatchedIds(admin, customerId, shop) {
  const id = customerNumber(customerId);
  if (!id) return [];
  await ensureDefinition(admin, shop);
  const data = await graphql(admin, READ_QUERY, { handle: handleFor(id) });
  return parseProductList(data.metaobjectByHandle?.field?.value);
}

// Newest first; adding one already there moves it to the top.
export function toggled(list, productId, on) {
  const rest = list.filter((entry) => entry !== productId);
  return (on ? [productId, ...rest] : rest).slice(0, MAX_ITEMS);
}

export async function setWatched(admin, customerId, productIdValue, on, shop) {
  const id = customerNumber(customerId);
  if (!id) throw new WatchlistError('Sign in to save items to your watch list.', 401);
  const productId = productGid(productIdValue);
  if (!productId) throw new WatchlistError('That item could not be found.');
  const current = await getWatchedIds(admin, id, shop);
  const next = toggled(current, productId, Boolean(on));
  const data = await graphql(admin, UPSERT_MUTATION, {
    handle: handleFor(id),
    metaobject: {
      fields: [
        { key: 'customer_id', value: id },
        { key: 'products', value: JSON.stringify(next) },
      ],
    },
  });
  const errors = data.metaobjectUpsert?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  return next;
}

// What the watch list page shows. Items no longer listed are left out.
export async function watchedProducts(admin, ids) {
  if (!ids.length) return [];
  const data = await graphql(admin, PRODUCTS_QUERY, { ids });
  return (data.nodes || [])
    .filter((node) => node?.id && node.status === 'ACTIVE')
    .map((node) => ({
      id: node.id,
      title: node.title,
      url: `/products/${node.handle}`,
      brand: node.vendor && node.vendor !== 'Unbranded' ? node.vendor : '',
      image: node.featuredMedia?.preview?.image?.url || '',
      imageAlt: node.featuredMedia?.preview?.image?.altText || node.title,
      price: Number(node.priceRangeV2?.minVariantPrice?.amount || 0),
      currency: node.priceRangeV2?.minVariantPrice?.currencyCode || 'CAD',
      available: Number(node.totalInventory || 0) > 0,
    }));
}
