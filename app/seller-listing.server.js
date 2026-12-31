// A seller changes one of their live items from the "Sell with us" page.
// Like eBay or Kijiji, the change shows on the store right away: title,
// description, details, photos, price and how many are left. When the
// price goes down, the old price shows crossed out beside the new one.

import { randomUUID } from 'node:crypto';
import { sellerDescription, sellerSeo } from './lib/itemFields.js';
import { categoryTag } from './category-collections.server.js';
import { setItemProductFields } from './item-metafields.server.js';
import { setPackedDimensions } from './packed-dimensions.server.js';
import { showTypeInMenu } from './product-types.server.js';
import { gramsToUnit, typeName, weightUnitOf } from './lib/recordDetails.js';

const LISTING_QUERY = `#graphql
  query SellerLiveListing($id: ID!) {
    product(id: $id) {
      id
      productType
      tags
      media(first: 30) { nodes { id ... on MediaImage { image { url } } } }
      variants(first: 1) {
        nodes {
          id
          price
          compareAtPrice
          inventoryItem {
            id
            inventoryLevels(first: 20) {
              nodes { location { id } quantities(names: ["available"]) { name quantity } }
            }
          }
        }
      }
    }
  }
`;

const PRODUCT_UPDATE = `#graphql
  mutation SellerListingUpdate($product: ProductUpdateInput!) {
    productUpdate(product: $product) { product { id } userErrors { field message } }
  }
`;

const VARIANT_UPDATE = `#graphql
  mutation SellerListingPrice($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
  }
`;

const STOCK_SET = `#graphql
  mutation SellerListingStock($input: InventorySetQuantitiesInput!, $key: String!) {
    inventorySetQuantities(input: $input) @idempotent(key: $key) { userErrors { field message } }
  }
`;

const FILE_UPDATE = `#graphql
  mutation SellerListingPhotos($files: [FileUpdateInput!]!) {
    fileUpdate(files: $files) { userErrors { field message } }
  }
`;

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

function check(result, what) {
  const errors = result?.userErrors || [];
  if (errors.length) throw new Error(`${what}: ${errors.map((error) => error.message).join(', ')}`);
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

const availableAt = (level) => level.quantities?.find((entry) => entry.name === 'available')?.quantity ?? 0;

// The live product as the seller's edit form needs it.
export async function readLiveListing(admin, productId) {
  const data = await run(admin, LISTING_QUERY, { id: productId });
  const product = data.product;
  if (!product) return null;
  const variant = product.variants.nodes[0] || null;
  const levels = variant?.inventoryItem?.inventoryLevels?.nodes || [];
  return {
    id: product.id,
    productType: product.productType || '',
    tags: product.tags || [],
    photos: product.media.nodes.filter((entry) => entry.image?.url).map((entry) => ({ id: entry.id, url: entry.image.url })),
    variantId: variant?.id || '',
    price: Number(variant?.price || 0),
    compareAtPrice: variant?.compareAtPrice == null ? null : Number(variant.compareAtPrice),
    inventoryItemId: variant?.inventoryItem?.id || '',
    levels,
    available: levels.reduce((sum, level) => sum + Math.max(0, availableAt(level)), 0),
  };
}

// The crossed-out "was" price after a price change. Lowering the price
// shows the higher price it was; raising it to or past that clears it.
export function wasPrice(oldPrice, newPrice, currentWas) {
  const before = Number(oldPrice) || 0;
  const after = Number(newPrice) || 0;
  const was = Number(currentWas) || 0;
  const highest = Math.max(before, was);
  return after < highest ? highest.toFixed(2) : null;
}

// item: the saved item after the edit (title, brand, category, size,
// condition, productDescription, specifics, parcel, shipsFrom, acceptOffers).
export async function updateLiveListing(admin, session, {
  productId, live, item, previousCategory, previousType = '', price, available, keepPhotoIds, newPhotoIds, consignor, shop, weightUnit,
}) {
  const title = item.shopifyTitle;
  const oldTag = categoryTag(previousCategory);
  const newTag = categoryTag(item.category);
  const tags = live.tags.filter((tag) => !(oldTag && oldTag !== newTag && tag.toLowerCase() === oldTag.toLowerCase()));
  if (newTag && !tags.some((tag) => tag.toLowerCase() === newTag.toLowerCase())) tags.push(newTag);
  const seo = sellerSeo({ title, brand: item.brand, size: item.size, condition: item.condition, description: item.productDescription });
  const description = sellerDescription(item);
  // The store may have given it a better type when approving it. That stays
  // until the seller picks another type or category.
  const sellerType = String(item.specifics?.itemType || '');
  const storeType = typeName(live.productType, previousCategory);
  const type = storeType && item.category === previousCategory && sellerType === previousType ? storeType : sellerType;
  const updated = await run(admin, PRODUCT_UPDATE, {
    product: {
      id: productId,
      title,
      descriptionHtml: `<p>${escapeHtml(description).replaceAll('\n', '<br>')}</p>`,
      vendor: item.brand,
      productType: type || item.category,
      tags,
      seo: { title: seo.seoTitle, description: seo.seoDescription },
    },
  });
  check(updated.productUpdate, 'Could not update the listing');

  if (live.variantId) {
    const variant = {
      id: live.variantId,
      price: Number(price).toFixed(2),
      compareAtPrice: wasPrice(live.price, price, live.compareAtPrice),
    };
    if (item.parcel?.weightG) {
      const unit = weightUnitOf(weightUnit);
      variant.inventoryItem = { measurement: { weight: { value: Number(gramsToUnit(item.parcel.weightG, weightUnit)), unit } } };
    }
    const priced = await run(admin, VARIANT_UPDATE, { productId, variants: [variant] });
    check(priced.productVariantsBulkUpdate, 'Could not update the price');
  }

  // How many are left: set where the stock is kept.
  if (live.inventoryItemId && live.levels.length && available !== live.available) {
    const level = live.levels.reduce((best, entry) => (availableAt(entry) > availableAt(best) ? entry : best), live.levels[0]);
    const others = live.available - Math.max(0, availableAt(level));
    const quantity = Math.max(0, available - others);
    const set = await run(admin, STOCK_SET, {
      input: {
        name: 'available',
        reason: 'correction',
        quantities: [{
          inventoryItemId: live.inventoryItemId,
          locationId: level.location.id,
          quantity,
          changeFromQuantity: availableAt(level),
        }],
      },
      key: randomUUID(),
    });
    check(set.inventorySetQuantities, 'Could not update how many are left');
  }

  // Photos: take off the ones the seller removed, add the new ones.
  const keep = new Set(keepPhotoIds);
  const files = [
    ...live.photos.filter((photo) => !keep.has(photo.id)).map((photo) => ({ id: photo.id, referencesToRemove: [productId] })),
    ...newPhotoIds.map((id) => ({ id, referencesToAdd: [productId], alt: title.slice(0, 512) })),
  ];
  if (files.length) {
    const photos = await run(admin, FILE_UPDATE, { files });
    check(photos.fileUpdate, 'Could not update the photos');
  }

  await setItemProductFields(admin, productId, { ...item, specifics: { ...(item.specifics || {}), itemType: typeName(type, item.category) } }, consignor, shop);
  await showTypeInMenu(admin, item.category, type, shop, item.brand);
  await setPackedDimensions(admin, session, productId, item.parcel, weightUnit);
}
