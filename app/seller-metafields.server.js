// Seller details saved on each seller-shipped Shopify product, so the
// store can see who a product belongs to and how to reach them right from
// the product in Shopify admin.
//
// Only "Ships from" and the seller's shop name and page are shown to buyers. Contact details and social media
// stay in admin, so buyers can't go around the store to the seller.

import { sellerStorePath, sellerStoreTitle } from './seller-store.server.js';

const NAMESPACE = 'seller';

export const SELLER_PRODUCT_FIELDS = [
  { key: 'ships_from', name: 'Ships from', type: 'single_line_text_field', storefront: 'PUBLIC_READ' },
  // The seller's shop name and their page in the store, for a "Sold by"
  // card on the product page.
  { key: 'shop_name', name: 'Seller shop name', type: 'single_line_text_field', storefront: 'PUBLIC_READ' },
  { key: 'shop_url', name: 'Seller shop page', type: 'single_line_text_field', storefront: 'PUBLIC_READ' },
  { key: 'name', name: 'Seller', type: 'single_line_text_field' },
  { key: 'number', name: 'Seller number', type: 'single_line_text_field' },
  { key: 'phone', name: 'Seller phone', type: 'single_line_text_field' },
  { key: 'email', name: 'Seller email', type: 'single_line_text_field' },
  { key: 'instagram', name: 'Seller Instagram', type: 'url' },
  { key: 'facebook', name: 'Seller Facebook', type: 'url' },
  { key: 'tiktok', name: 'Seller TikTok', type: 'url' },
  { key: 'youtube', name: 'Seller YouTube', type: 'url' },
  { key: 'website', name: 'Seller website', type: 'url' },
  { key: 'other_sites', name: 'Seller also sells on', type: 'multi_line_text_field' },
];

const DEFINITION_MUTATION = `#graphql
  mutation SellerProductField($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id }
      userErrors { field message code }
    }
  }
`;

const SET_MUTATION = `#graphql
  mutation SetSellerProductFields($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

const DELETE_MUTATION = `#graphql
  mutation ClearSellerProductFields($metafields: [MetafieldIdentifierInput!]!) {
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

// The boxes show up, labelled, on every product page in Shopify admin.
// Safe to run every time: ones that already exist are left as they are.
const readyShops = new Set();
async function ensureDefinitions(admin, shop) {
  if (shop && readyShops.has(shop)) return;
  for (const entry of SELLER_PRODUCT_FIELDS) {
    const data = await graphql(admin, DEFINITION_MUTATION, {
      definition: {
        name: entry.name,
        namespace: NAMESPACE,
        key: entry.key,
        type: entry.type,
        ownerType: 'PRODUCT',
        pin: true,
        access: { storefront: entry.storefront || 'NONE' },
      },
    });
    const errors = (data.metafieldDefinitionCreate?.userErrors || [])
      .filter((error) => error.code !== 'TAKEN' && !/taken|already exists/i.test(error.message));
    if (errors.length) console.warn('Seller product field', entry.key, errors.map((error) => error.message).join(', '));
  }
  if (shop) readyShops.add(shop);
}

export function sellerProductValues(consignor = {}) {
  const application = consignor.sellerApplication || {};
  const link = (value) => (/^https?:\/\/\S+$/i.test(String(value || '')) ? String(value) : '');
  return {
    ships_from: [consignor.city, consignor.province].filter(Boolean).join(', '),
    shop_name: consignor.number ? sellerStoreTitle(consignor) : '',
    shop_url: consignor.number ? sellerStorePath(consignor.number) : '',
    name: [consignor.firstName, consignor.lastName].filter(Boolean).join(' '),
    number: consignor.number ? `#${consignor.number}` : '',
    phone: consignor.phone || '',
    email: consignor.email || '',
    instagram: link(application.instagram),
    facebook: link(application.facebook),
    tiktok: link(application.tiktok),
    youtube: link(application.youtube),
    website: link(application.website),
    other_sites: [...(application.otherSites || []), application.link].filter(Boolean).join('\n'),
  };
}

// Writes the seller's details onto their products. Never stops a listing
// from going live: problems are logged.
export async function setSellerProductFields(admin, productIds, consignor, shop) {
  const ids = [...new Set((productIds || []).filter((id) => String(id).startsWith('gid://shopify/Product/')))];
  if (!ids.length || !consignor) return;
  try {
    await ensureDefinitions(admin, shop);
    const values = sellerProductValues(consignor);
    const typeOf = Object.fromEntries(SELLER_PRODUCT_FIELDS.map((entry) => [entry.key, entry.type]));
    const set = [];
    const clear = [];
    for (const ownerId of ids) {
      for (const [key, value] of Object.entries(values)) {
        if (value) set.push({ ownerId, namespace: NAMESPACE, key, type: typeOf[key], value });
        else clear.push({ ownerId, namespace: NAMESPACE, key });
      }
    }
    for (let start = 0; start < set.length; start += 25) {
      const data = await graphql(admin, SET_MUTATION, { metafields: set.slice(start, start + 25) });
      const errors = data.metafieldsSet?.userErrors || [];
      if (errors.length) console.warn('Seller product fields', errors.map((error) => error.message).join(', '));
    }
    for (let start = 0; start < clear.length; start += 25) {
      await graphql(admin, DELETE_MUTATION, { metafields: clear.slice(start, start + 25) }).catch(() => null);
    }
  } catch (error) {
    console.warn('Could not save seller details on products', error?.message);
  }
}
