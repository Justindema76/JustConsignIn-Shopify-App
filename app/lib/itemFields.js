import { specificsLines } from './recordDetails.js';

export const CATEGORIES = [
  'Clothing',
  'Shoes',
  'Jewellery',
  'Handbags & Accessories',
  'Baby & Kids',
  'Toys & Games',
  'Bicycles & Cycling',
  'Sporting Goods',
  'Outdoor & Camping',
  'Home Decor',
  'Furniture',
  'Kitchen & Housewares',
  'Electronics',
  'Appliances',
  'Books & Media',
  'Video Games',
  'Collectibles',
  'Tools',
  'Automotive',
  'Pet Supplies',
  'Art',
  'Other',
];

export const CONDITIONS = ['New with tags', 'New without tags', 'Like new', 'Good', 'Fair'];

export function buildShopifyAutoFill(item = {}) {
  const description = String(item.description || '').trim();
  const brand = String(item.brand || '').trim();
  const size = String(item.size || '').trim();
  const condition = String(item.condition || '').trim();
  const category = String(item.category || '').trim();
  const type = String(item.itemType || item.type || '').trim();

  return {
    shopifyTitle: description,
    shopifyPrice: item.price ?? '',
    vendor: brand,
    // Only the tag the Consignment collection needs. Brand, type, condition
    // and consignor already live in their own fields, and a tag per value
    // floods the store's tag list.
    tags: 'Consignment',
    productDescription: [
      description,
      brand ? `Brand: ${brand}` : '',
      size ? `Size: ${size}` : '',
      condition ? `Condition: ${condition}` : '',
      category ? `Category: ${category}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    productType: type || category,
    seoTitle: '',
    seoDescription: '',
  };
}

// Tags every seller-shipped item carries. "Marketplace" puts it in the
// store's Marketplace collection, kept apart from in-store consignment.
export const SELLER_ITEM_TAGS = ['Marketplace', 'Ships from seller'];
// Tags seller-shipped items must never carry.
export const NOT_SELLER_ITEM_TAGS = ['Consignment'];

function clip(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trim()}\u2026`;
}

// Search engine title and description, written from the item itself.
export function sellerSeo({ title, brand, size, condition, description }) {
  const name = String(title || '').trim();
  const maker = String(brand || '').trim();
  const seoTitle = clip(
    maker && !name.toLowerCase().includes(maker.toLowerCase()) ? `${name} \u2013 ${maker}` : name,
    70,
  );
  const facts = [maker, size ? `size ${size}` : '', condition ? `${condition} condition` : '']
    .filter(Boolean)
    .join(', ');
  const seoDescription = clip(
    [String(description || '').trim(), facts ? `${facts.charAt(0).toUpperCase()}${facts.slice(1)}.` : '']
      .filter(Boolean)
      .join(' '),
    160,
  );
  return { seoTitle, seoDescription };
}

// The product description buyers see: the seller's words, then every
// detail they gave, then where it ships from.
export function sellerDescription(item = {}) {
  const specifics = item.specifics || null;
  const details = [
    item.condition ? `Condition: ${item.condition}` : '',
    specifics?.flaws ? `Flaws: ${specifics.flaws}` : '',
    item.size ? `Size: ${item.size}` : '',
    item.brand ? `Brand: ${item.brand}` : '',
    ...specificsLines(specifics),
    item.shipsFrom ? `Ships from: ${item.shipsFrom}` : '',
  ].filter(Boolean);
  return [String(item.productDescription || '').trim(), details.join('\n')].filter(Boolean).join('\n\n');
}

// The full Shopify listing for a seller's item, filled in from what the
// seller posted, ready for the store to check before it goes live.
export function sellerListing(item = {}, weight = '', weightUnit = 'KILOGRAMS') {
  const title = String(item.shopifyTitle || item.description || '').trim();
  const sellerText = String(item.productDescription || '').trim();
  const photos = item.sellerPhotos?.length
    ? item.sellerPhotos
    : item.photo ? [{ id: item.photoId, url: item.photo }] : [];
  return {
    shopifyTitle: title,
    shopifyPrice: item.shopifyPrice ?? item.price ?? '',
    productDescription: sellerDescription(item),
    vendor: item.brand || '',
    productType: item.specifics?.itemType || item.category || '',
    tags: SELLER_ITEM_TAGS.join(', '),
    collections: [],
    shopifyCategoryId: item.shopifyCategoryId || '',
    shopifyCategoryName: item.shopifyCategoryName || '',
    shopifyHandle: '',
    sku: item.itemNumber || '',
    weight,
    weightUnit,
    media: photos.map((photo) => ({ id: photo.id, url: photo.url, alt: title })),
    photo: photos[0]?.url || null,
    photoId: photos[0]?.id || null,
    shopifyStatus: 'ACTIVE',
    publishToPos: false,
    publishOnline: true,
    publishMeta: false,
    ...sellerSeo({ title, brand: item.brand, size: item.size, condition: item.condition, description: sellerText }),
  };
}
