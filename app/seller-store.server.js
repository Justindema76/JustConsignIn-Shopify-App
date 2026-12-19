import { setSellerCollectionFields } from './item-metafields.server.js';
// Each approved seller's own page in the store: a smart collection that
// holds every product tagged with their seller tag. Sellers share the link
// to push their own items; their social links show on it as a perk.
//
// Never stops an approval or a listing: problems are logged.

async function graphql(admin, query, variables = {}) {
  const response = await admin.graphql(query, { variables });
  const json = await response.json();
  if (json.errors?.length) throw new Error(json.errors.map((error) => error.message).join(', '));
  return json.data;
}

export function sellerTag(number) {
  return `seller-${Number(number) || 0}`;
}

export function sellerStoreHandle(number) {
  return `seller-${Number(number) || 0}`;
}

export function sellerStorePath(number) {
  return `/collections/${sellerStoreHandle(number)}`;
}

// Their shop name if they gave one, otherwise "Jane D.'s shop".
export function sellerStoreTitle(consignor = {}) {
  const shopName = String(consignor.sellerApplication?.shopName || '').trim();
  if (shopName) return shopName;
  const first = String(consignor.firstName || '').trim();
  const initial = String(consignor.lastName || '').trim().slice(0, 1);
  const name = [first, initial ? `${initial}.` : ''].filter(Boolean).join(' ');
  return name ? `${name}'s shop` : `Seller #${consignor.number}'s shop`;
}

// First name and last initial, for "Items from Jane D.".
function sellerShortName(consignor = {}) {
  const first = String(consignor.firstName || '').trim();
  const initial = String(consignor.lastName || '').trim().slice(0, 1);
  return [first, initial ? `${initial}.` : ''].filter(Boolean).join(' ') || `Seller #${consignor.number}`;
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

// The public links a seller chose to share, in the order shown.
export const SELLER_SOCIALS = [
  ['instagram', 'Instagram'],
  ['tiktok', 'TikTok'],
  ['facebook', 'Facebook'],
  ['youtube', 'YouTube'],
  ['website', 'Website'],
];

export function sellerSocialLinks(consignor = {}) {
  const application = consignor.sellerApplication || {};
  return SELLER_SOCIALS
    .map(([key, label]) => ({ key, label, href: String(application[key] || '') }))
    .filter((entry) => /^https?:\/\/\S+$/i.test(entry.href));
}

// The page text: their bio, where they ship from, and links to the social
// media they chose to share. Classes let the theme style each part.
export function sellerStoreDescription(consignor = {}) {
  const application = consignor.sellerApplication || {};
  const where = [consignor.city, consignor.province].filter(Boolean).join(', ');
  const bio = String(application.bio || '').trim();
  const parts = [];
  if (bio) {
    const paragraphs = bio.split(/\n{2,}/).map((entry) => `<p>${escapeHtml(entry).replace(/\n/g, '<br>')}</p>`).join('');
    parts.push(`<div class="jci-seller-bio">${paragraphs}</div>`);
  }
  parts.push(`<p class="jci-seller-from">Items from ${escapeHtml(sellerShortName(consignor))}${where ? `, shipping from ${escapeHtml(where)}` : ''}.</p>`);
  const socials = sellerSocialLinks(consignor).map((entry) => (
    `<a class="jci-follow jci-follow--${entry.key}" href="${escapeHtml(entry.href)}" target="_blank" rel="noopener nofollow">${entry.label}</a>`
  ));
  if (socials.length) parts.push(`<p class="jci-seller-follow">Follow: ${socials.join(' ')}</p>`);
  return parts.join('');
}

const FIND_QUERY = `#graphql
  query SellerStore($identifier: CollectionIdentifierInput!) {
    collectionByIdentifier(identifier: $identifier) { id handle }
    publications(first: 20) { nodes { id name } }
  }
`;

const CREATE_MUTATION = `#graphql
  mutation CreateSellerStore($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection { id handle }
      userErrors { field message }
    }
  }
`;

const UPDATE_MUTATION = `#graphql
  mutation UpdateSellerStore($input: CollectionInput!) {
    collectionUpdate(input: $input) {
      collection { id handle }
      userErrors { field message }
    }
  }
`;

const PUBLISH_MUTATION = `#graphql
  mutation PublishSellerStore($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
      userErrors { field message }
    }
  }
`;

const TAGS_REMOVE_MUTATION = `#graphql
  mutation UntagSellerProduct($id: ID!, $tags: [String!]!) {
    tagsRemove(id: $id, tags: $tags) {
      userErrors { field message }
    }
  }
`;

const TAGS_ADD_MUTATION = `#graphql
  mutation TagSellerProduct($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      userErrors { field message }
    }
  }
`;

// Makes sure the seller's page exists, is on the online store, shows their
// current details, and that the given products are on it.
// The store-wide Marketplace page: every online seller's items, kept
// apart from the in-store Consignment collection.
async function ensureMarketplace(admin, publications) {
  const found = await graphql(admin, FIND_QUERY, { identifier: { handle: 'marketplace' } });
  if (found.collectionByIdentifier?.id) return;
  const data = await graphql(admin, CREATE_MUTATION, {
    input: {
      title: 'Marketplace',
      handle: 'marketplace',
      descriptionHtml: '<p>Items from our online sellers, shipped straight from them.</p>',
      ruleSet: { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'Marketplace' }] },
    },
  });
  const errors = data.collectionCreate?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  const online = (publications || []).find((entry) => /online store/i.test(entry.name || ''));
  if (online) {
    await graphql(admin, PUBLISH_MUTATION, { id: data.collectionCreate.collection.id, input: [{ publicationId: online.id }] });
  }
}

export async function ensureSellerStore(admin, consignor, productIds = []) {
  if (!consignor?.number) return null;
  try {
    const handle = sellerStoreHandle(consignor.number);
    const tag = sellerTag(consignor.number);
    const found = await graphql(admin, FIND_QUERY, { identifier: { handle } });
    const photoUrl = String(consignor.sellerApplication?.photoUrl || '');
    const fields = {
      title: sellerStoreTitle(consignor),
      descriptionHtml: sellerStoreDescription(consignor),
      // Their profile photo is the page's picture.
      ...(photoUrl ? { image: { src: photoUrl, altText: sellerStoreTitle(consignor) } } : {}),
    };
    let id = found.collectionByIdentifier?.id;
    if (id) {
      const data = await graphql(admin, UPDATE_MUTATION, { input: { id, ...fields } });
      const errors = data.collectionUpdate?.userErrors || [];
      if (errors.length) console.warn('Seller store update', errors.map((error) => error.message).join(', '));
    } else {
      const data = await graphql(admin, CREATE_MUTATION, {
        input: {
          ...fields,
          handle,
          ruleSet: { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: tag }] },
        },
      });
      const errors = data.collectionCreate?.userErrors || [];
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
      id = data.collectionCreate.collection.id;
      const online = (found.publications?.nodes || []).find((entry) => /online store/i.test(entry.name || ''));
      if (online) {
        const published = await graphql(admin, PUBLISH_MUTATION, { id, input: [{ publicationId: online.id }] });
        const errors2 = published.publishablePublish?.userErrors || [];
        if (errors2.length) console.warn('Seller store publish', errors2.map((error) => error.message).join(', '));
      }
    }
    await setSellerCollectionFields(admin, id, consignor);
    await ensureMarketplace(admin, found.publications?.nodes).catch((error) => {
      console.warn('Could not set up the Marketplace collection', error?.message);
    });
    // Online seller items: on their page and in Marketplace, never in the
    // in-store Consignment collection.
    for (const productId of [...new Set(productIds)].filter((entry) => String(entry).startsWith('gid://shopify/Product/'))) {
      const data = await graphql(admin, TAGS_ADD_MUTATION, { id: productId, tags: [tag, 'Marketplace', 'Ships from seller'] });
      const errors = data.tagsAdd?.userErrors || [];
      if (errors.length) console.warn('Seller store tag', errors.map((error) => error.message).join(', '));
      await graphql(admin, TAGS_REMOVE_MUTATION, { id: productId, tags: ['Consignment'] }).catch(() => null);
    }
    return { handle, path: sellerStorePath(consignor.number) };
  } catch (error) {
    console.warn('Could not set up the seller store page', error?.message);
    return null;
  }
}
