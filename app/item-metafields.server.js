// Item details saved on every Shopify product as their own fields, so the
// store's product page can show a details table and the collection pages
// can filter by them (Search & Discovery only offers fields that have a
// definition). Also two fields on each seller's shop page (collection):
// where they ship from and when they joined.
//
// Everything here is shown to buyers. Nothing private goes in.

import { returnsSummary, specificFieldsFor } from './lib/recordDetails.js';
import { ensureCategoryCollection, categoryTag } from './category-collections.server.js';

const NAMESPACE = 'item';

export const ITEM_PRODUCT_FIELDS = [
  { key: 'condition', name: 'Condition', type: 'single_line_text_field' },
  { key: 'size', name: 'Size', type: 'single_line_text_field' },
  { key: 'brand', name: 'Brand', type: 'single_line_text_field' },
  { key: 'colour', name: 'Colour', type: 'single_line_text_field' },
  { key: 'department', name: 'For', type: 'single_line_text_field' },
  { key: 'age_group', name: 'Age', type: 'single_line_text_field' },
  { key: 'category', name: 'Category', type: 'single_line_text_field' },
  { key: 'item_type', name: 'Type', type: 'single_line_text_field' },
  { key: 'material', name: 'Material', type: 'single_line_text_field' },
  { key: 'flaws', name: 'Flaws', type: 'multi_line_text_field' },
  { key: 'features', name: 'Features and specs', type: 'multi_line_text_field' },
  { key: 'measurements', name: 'Measurements', type: 'multi_line_text_field' },
  { key: 'original_retail', name: 'Original retail price', type: 'number_decimal' },
  { key: 'fulfillment', name: 'Ships from seller or in store', type: 'single_line_text_field' },
  { key: 'accepts_offers', name: 'Takes offers', type: 'single_line_text_field' },
  { key: 'sport', name: 'Sport', type: 'single_line_text_field' },
  { key: 'player', name: 'Player', type: 'single_line_text_field' },
  { key: 'team', name: 'Team', type: 'single_line_text_field' },
  { key: 'year', name: 'Year or season', type: 'single_line_text_field' },
  { key: 'signed', name: 'Signed', type: 'single_line_text_field' },
  { key: 'authenticated_by', name: 'Authenticated by', type: 'single_line_text_field' },
  { key: 'grade', name: 'Grade', type: 'single_line_text_field' },
  { key: 'original_box', name: 'Original box included', type: 'single_line_text_field' },
];

export const SELLER_COLLECTION_FIELDS = [
  { key: 'ships_from', name: 'Seller ships from', type: 'single_line_text_field' },
  { key: 'joined', name: 'Seller joined', type: 'date' },
  { key: 'cover', name: 'Seller cover photo', type: 'single_line_text_field' },
  { key: 'cover_focus', name: 'Seller cover position', type: 'single_line_text_field' },
  { key: 'theme', name: 'Seller banner colour', type: 'single_line_text_field' },
  { key: 'links', name: 'Seller links', type: 'json' },
  { key: 'seller_type', name: 'Private seller or business', type: 'single_line_text_field' },
  { key: 'business_name', name: 'Seller business name', type: 'single_line_text_field' },
  { key: 'shipping_policy', name: 'Seller shipping policy', type: 'multi_line_text_field' },
  { key: 'shipping_policy_url', name: 'Seller shipping policy link', type: 'single_line_text_field' },
  { key: 'returns_summary', name: 'Seller returns', type: 'single_line_text_field' },
  { key: 'returns_policy', name: 'Seller returns policy', type: 'multi_line_text_field' },
  { key: 'returns_policy_url', name: 'Seller returns policy link', type: 'single_line_text_field' },
];

const DEFINITION_MUTATION = `#graphql
  mutation ItemField($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id }
      userErrors { field message code }
    }
  }
`;

const SET_MUTATION = `#graphql
  mutation SetItemFields($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

const DELETE_MUTATION = `#graphql
  mutation ClearItemFields($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      deletedMetafields { key }
      userErrors { field message }
    }
  }
`;

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

async function createDefinitions(admin, list, namespace, ownerType) {
  for (const entry of list) {
    const data = await graphql(admin, DEFINITION_MUTATION, {
      definition: {
        name: entry.name,
        namespace,
        key: entry.key,
        type: entry.type,
        ownerType,
        pin: true,
        access: { storefront: 'PUBLIC_READ' },
      },
    });
    const errors = (data.metafieldDefinitionCreate?.userErrors || [])
      .filter((error) => error.code !== 'TAKEN' && !/taken|already exists|in use/i.test(error.message));
    if (errors.length) console.warn('Item field', namespace, entry.key, errors.map((error) => error.message).join(', '));
  }
}

const readyShops = new Set();
export async function ensureItemDefinitions(admin, shop) {
  if (shop && readyShops.has(shop)) return;
  await createDefinitions(admin, ITEM_PRODUCT_FIELDS, NAMESPACE, 'PRODUCT');
  await createDefinitions(admin, SELLER_COLLECTION_FIELDS, 'seller', 'COLLECTION');
  if (shop) readyShops.add(shop);
}

const text = (value) => String(value ?? '').trim();

// The buyer-facing details of one item, from what the store or seller
// entered. Empty ones are left out (and cleared on the product).
export function itemProductValues(item = {}, consignor = null) {
  const specifics = item.specifics && typeof item.specifics === 'object' ? item.specifics : {};
  const unit = specifics.measureUnit === 'in' ? 'in' : 'cm';
  const fields = specifics.kind ? specificFieldsFor(specifics.kind) : [];
  const measurements = fields
    .filter((field) => field.type === 'measure' && specifics[field.key] !== '' && specifics[field.key] != null)
    .map((field) => `${field.label}: ${specifics[field.key]} ${unit}`)
    .join('\n');
  const colours = Array.isArray(specifics.colours) ? specifics.colours.join(', ') : text(specifics.colours);
  const grade = specifics.graded === 'Yes' ? [specifics.grader, specifics.grade].map(text).filter(Boolean).join(' ') : '';
  const retail = Number(specifics.retailPrice);
  const online = Boolean(consignor?.customerId) || item.source === 'seller';
  const flaws = text(specifics.flaws);
  return {
    condition: text(item.condition),
    size: text([item.size, specifics.sizeSystem && item.size ? `(${specifics.sizeSystem})` : ''].filter(Boolean).join(' ')),
    brand: text(item.brand || item.vendor),
    colour: colours,
    department: text(specifics.department),
    age_group: text(specifics.ageGroup),
    category: text(item.category),
    item_type: text(specifics.itemType),
    material: text(specifics.material),
    flaws,
    features: text(specifics.features),
    measurements,
    original_retail: Number.isFinite(retail) && retail > 0 ? retail.toFixed(2) : '',
    fulfillment: online ? 'Ships from seller' : 'In store',
    // Online sellers choose per item, and so does the store for the rest.
    accepts_offers: (online ? item.acceptOffers === true : item.takeOffers !== false) ? 'Yes' : 'No',
    sport: text(specifics.sport),
    player: text(specifics.player),
    team: text(specifics.team),
    year: text(specifics.year),
    signed: text(specifics.signed),
    authenticated_by: specifics.signed === 'Yes' && specifics.authenticator !== 'Not authenticated' ? text(specifics.authenticator) : '',
    grade,
    original_box: text(specifics.originalBox),
  };
}

async function writeValues(admin, ownerId, namespace, list, values) {
  const typeOf = Object.fromEntries(list.map((entry) => [entry.key, entry.type]));
  const set = [];
  const clear = [];
  for (const [key, value] of Object.entries(values)) {
    if (!typeOf[key] || value === undefined) continue;
    if (value) set.push({ ownerId, namespace, key, type: typeOf[key], value: String(value) });
    else clear.push({ ownerId, namespace, key });
  }
  for (let start = 0; start < set.length; start += 25) {
    const data = await graphql(admin, SET_MUTATION, { metafields: set.slice(start, start + 25) });
    const errors = data.metafieldsSet?.userErrors || [];
    if (errors.length) console.warn('Item fields', errors.map((error) => error.message).join(', '));
  }
  for (let start = 0; start < clear.length; start += 25) {
    await graphql(admin, DELETE_MUTATION, { metafields: clear.slice(start, start + 25) }).catch(() => null);
  }
}

// Never stops an item from being saved or listed: problems are logged.
export async function setItemProductFields(admin, productId, item, consignor, shop) {
  if (!String(productId || '').startsWith('gid://shopify/Product/')) return;
  try {
    await ensureItemDefinitions(admin, shop);
    await writeValues(admin, productId, NAMESPACE, ITEM_PRODUCT_FIELDS, itemProductValues(item, consignor));
  } catch (error) {
    console.warn('Could not save item details on the product', error?.message);
  }
}

// The seller turned offers on or off for one listed item.
export async function setItemOffersField(admin, productId, on, shop) {
  if (!String(productId || '').startsWith('gid://shopify/Product/')) return;
  try {
    await ensureItemDefinitions(admin, shop);
    await writeValues(admin, productId, NAMESPACE, ITEM_PRODUCT_FIELDS, { accepts_offers: on ? 'Yes' : 'No' });
  } catch (error) {
    console.warn('Could not save offers setting on the product', error?.message);
  }
}

// The store changed one listed item's type.
export async function setItemTypeField(admin, productId, type, shop) {
  if (!String(productId || '').startsWith('gid://shopify/Product/')) return;
  try {
    await ensureItemDefinitions(admin, shop);
    await writeValues(admin, productId, NAMESPACE, ITEM_PRODUCT_FIELDS, { item_type: text(type) });
  } catch (error) {
    console.warn('Could not save the type on the product', error?.message);
  }
}

// The store edited one listed item: the details that changed follow on the
// product. The rest stay, as the store may have worded them its own way there.
export async function setItemDetailFields(admin, productId, before, after, shop) {
  if (!String(productId || '').startsWith('gid://shopify/Product/')) return;
  const was = itemProductValues(before);
  const now = itemProductValues(after);
  const changed = Object.fromEntries(['department', 'age_group', 'condition', 'size']
    .filter((key) => now[key] !== was[key]).map((key) => [key, now[key]]));
  if (!Object.keys(changed).length) return;
  try {
    await ensureItemDefinitions(admin, shop);
    await writeValues(admin, productId, NAMESPACE, ITEM_PRODUCT_FIELDS, changed);
  } catch (error) {
    console.warn('Could not save item details on the product', error?.message);
  }
}

const LINK_KINDS = ['instagram', 'facebook', 'tiktok', 'youtube', 'x', 'website'];

const policyLink = (value) => (/^https?:\/\/\S+$/i.test(String(value || '')) ? String(value) : '');

export function sellerCollectionValues(consignor = {}) {
  const joined = /^\d{4}-\d{2}-\d{2}/.test(String(consignor.dateJoined || '')) ? String(consignor.dateJoined).slice(0, 10) : '';
  const application = consignor.sellerApplication || {};
  const links = LINK_KINDS
    .map((type) => ({ type, url: String(application[type] || '') }))
    .filter((entry) => /^https:\/\/\S+$/i.test(entry.url))
    .map((entry) => (entry.type === 'website' ? { ...entry, label: entry.url.replace(/^https:\/\/(www\.)?/i, '').replace(/\/$/, '') } : entry));
  const cover = /^https:\/\/\S+$/i.test(String(application.coverUrl || '')) ? application.coverUrl : '';
  const banner = {
    cover,
    cover_focus: cover && application.coverFocus && application.coverFocus !== 'center' ? application.coverFocus : '',
    theme: application.bannerTheme && application.bannerTheme !== 'brand' ? application.bannerTheme : '',
    links: links.length ? JSON.stringify(links) : '',
  };
  // The banner is the seller's own: only their profile save clears it, so a
  // cover set another way stays when the page is updated for a new item.
  if (!consignor.profileSaved) {
    for (const key of Object.keys(banner)) if (!banner[key]) banner[key] = undefined;
  }
  return {
    ships_from: [consignor.city, consignor.province].filter(Boolean).join(', '),
    joined,
    ...banner,
    seller_type: { private: 'Private seller', business: 'Business' }[application.sellerType] || '',
    business_name: application.sellerType === 'business' ? String(application.businessName || '') : '',
    shipping_policy: String(application.shippingPolicy || ''),
    shipping_policy_url: policyLink(application.shippingPolicyUrl),
    returns_summary: returnsSummary(application),
    returns_policy: String(application.returnsPolicy || ''),
    returns_policy_url: policyLink(application.returnsPolicyUrl),
  };
}

export async function setSellerCollectionFields(admin, collectionId, consignor, shop) {
  if (!String(collectionId || '').startsWith('gid://shopify/Collection/')) return;
  try {
    await ensureItemDefinitions(admin, shop);
    await writeValues(admin, collectionId, 'seller', SELLER_COLLECTION_FIELDS, sellerCollectionValues(consignor));
  } catch (error) {
    console.warn('Could not save seller details on their shop page', error?.message);
  }
}

// One-time fill for products listed before these fields existed. Runs in
// the background the first time the app loads, then marks the shop done so
// it never runs again.
const FILL_MARK = { namespace: 'jci_app', key: 'item_fields_filled', value: 'v4' };
const FILL_CHECK = `#graphql
  query ItemFieldsFilled { shop { id metafield(namespace: "jci_app", key: "item_fields_filled") { value } } publications(first: 20) { nodes { id name } } }
`;
const filling = new Set();
const TAGS_ADD = `#graphql
  mutation TagCategory($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }
`;

export async function fillAllItemFieldsOnce(admin, items, consignors, shop) {
  const key = shop || 'shop';
  if (filling.has(key)) return { skipped: 'running' };
  filling.add(key);
  try {
    const check = await graphql(admin, FILL_CHECK, {});
    if (check.shop?.metafield?.value === FILL_MARK.value) return { skipped: 'done' };
    const online = (check.publications?.nodes || []).find((entry) => /online store/i.test(entry.name || ''));
    const byId = new Map((consignors || []).map((entry) => [entry.id, entry]));
    let count = 0;
    for (const item of items || []) {
      if (!String(item.shopifyProductId || '').startsWith('gid://shopify/Product/')) continue;
      await setItemProductFields(admin, item.shopifyProductId, item, byId.get(item.consignorId) || null, shop);
      const tag = categoryTag(item.category);
      if (tag) {
        await ensureCategoryCollection(admin, tag, online?.id, shop);
        await graphql(admin, TAGS_ADD, { id: item.shopifyProductId, tags: [tag] }).catch(() => null);
      }
      count += 1;
    }
    await graphql(admin, SET_MUTATION, {
      metafields: [{ ownerId: check.shop.id, namespace: FILL_MARK.namespace, key: FILL_MARK.key, type: 'single_line_text_field', value: FILL_MARK.value }],
    });
    console.log(`Item details filled on ${count} products`);
    return { filled: count };
  } catch (error) {
    console.warn('Could not fill item details on existing products', error?.message);
    return { error: error?.message };
  } finally {
    filling.delete(key);
  }
}
