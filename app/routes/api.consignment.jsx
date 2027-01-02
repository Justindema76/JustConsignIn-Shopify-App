import { newInvite } from '../consignor-portal.server';
import { onStoreTime, storeToday as today } from '../store-day.server';
import { checkedPayments, isEmail, unpaidSales } from '../payouts.server';
import { clearPayment, lockedItemIds, openPayments, paypalStatus, refreshPayouts, sendPayouts } from '../paypal.server';
import { askShopify, consignorRecordIds, everyRecord } from '../all-records.server';
import { authenticate } from '../shopify.server';
import { ensureMetaobjectsInstalled } from '../metaobjects.server';
import { getActivePlan, hasMarketplace, itemLimit, planAllows, requireTier2 } from '../billing.server';
import { consignmentLocations, resolveEnabledIds } from '../locations.server';
import { toCountryCode } from '../lib/addressFormats';
import { canUndoSale, isSold } from '../lib/consignmentHelpers';
import { NOT_SELLER_ITEM_TAGS, SELLER_ITEM_TAGS, sellerListing, sellerSeo } from '../lib/itemFields';
import { cleanShopHandle, ensureSellerStore } from '../seller-store.server';
import { setSellerProductFields } from '../seller-metafields.server';
import { keepProductTypes, shopifyBrand, showTypeInMenu, storeBrands, storeProductTypes } from '../product-types.server';
import { setItemDetailFields, setItemProductFields, setItemTypeField, fillAllItemFieldsOnce } from '../item-metafields.server';
import { ensureCategoryCollection, categoryTag } from '../category-collections.server';
import { clearProductStock, moveSellerStock, restoreProductStock } from '../seller-stock.server';
import { setPackedDimensions } from '../packed-dimensions.server';
import {
  DECLINED,
  SUBMITTED,
  cleanParcel,
  consignorDetails,
  gramsToUnit,
  weightUnitOf,
  itemDetails,
  parcelProblem,
  parseConsignorDetails,
  parseItemDetails,
  exactShopifyCategory,
  guessKind,
  cleanSellerApplication,
  specificFieldsFor,
  shopifyCategorySearches,
  typeName,
} from '../lib/recordDetails';
import { getSellerProgram, parseSellerProgram } from '../seller-program.server';
import { getStoreButtons, PRODUCT_OFFERS_FIELD, productSaysNoOffers } from '../store-buttons.server';
import { itemEarnings, labelCostOf } from '../lib/earnings.js';

const STOCK_LOCATIONS_QUERY = `#graphql
  query ItemStockLocations($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        variants(first: 1) {
          nodes {
            inventoryItem {
              inventoryLevels(first: 10) {
                nodes {
                  location { id }
                  quantities(names: ["on_hand"]) { quantity }
                }
              }
            }
          }
        }
      }
    }
  }
`;

const ITEM_FIELDS = `
  id
  handle
  fields {
    key
    jsonValue
    reference {
      ... on MediaImage {
        id
        image { url }
      }
      ... on GenericFile {
        id
        url
      }
      ... on Product {
        id
        title
        status
        handle
        ${PRODUCT_OFFERS_FIELD}
        descriptionHtml
        vendor
        productType
        tags
        featuredMedia {
          ... on MediaImage {
            id
            image { url }
          }
        }
        media(first: 20) {
          nodes {
            ... on MediaImage {
              id
              alt
              image { url }
            }
          }
        }
        collections(first: 20) {
          nodes {
            id
            title
            handle
          }
        }
        seo {
          title
          description
        }
        category {
          id
          fullName
        }
        variants(first: 1) {
          nodes {
            price
            sku
            inventoryItem { measurement { weight { value unit } } }
          }
        }
      }
    }
  }
`;

// Page one of everything; the two below fetch the rest for bigger stores.
const DATA_QUERY = `#graphql
  query ConsignmentData {
    shop {
      name
      myshopifyDomain
      currencyCode
      weightUnit
      shopAddress { countryCodeV2 province }
      locationsSetting: metafield(namespace: "justconsignin", key: "consignment_locations") { value }
      sellerProgramSetting: metafield(namespace: "justconsignin", key: "seller_program") { value }
    }
    locations(first: 100, includeInactive: true, includeLegacy: true, sortKey: NAME) {
      nodes {
        id
        name
        isActive
        fulfillmentService { id serviceName }
        address { formatted city province provinceCode countryCode }
      }
    }
    consignors: metaobjects(type: "consignor", first: 250) {
      nodes {
        id
        handle
        fields { key jsonValue }
      }
      pageInfo { hasNextPage endCursor }
    }
    items: metaobjects(type: "consignment_item", first: 250) {
      nodes { ${ITEM_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const MORE_CONSIGNORS_QUERY = `#graphql
  query MoreConsignors($after: String) {
    metaobjects(type: "consignor", first: 250, after: $after) {
      nodes { id handle fields { key jsonValue } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const MORE_ITEMS_QUERY = `#graphql
  query MoreConsignmentItems($after: String) {
    metaobjects(type: "consignment_item", first: 250, after: $after) {
      nodes { ${ITEM_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Changing an item number renames the item record (POS scanning, labels
// and lookups find items by handle = item number) and updates the SKU.
const ITEM_RENAME_MUTATION = `#graphql
  mutation RenameConsignmentItem($id: ID!, $handle: String!) {
    metaobjectUpdate(id: $id, metaobject: { handle: $handle }) {
      metaobject { id handle }
      userErrors { field message code }
    }
  }
`;

const PRODUCT_FIRST_VARIANT_QUERY = `#graphql
  query ProductFirstVariant($id: ID!) {
    product(id: $id) {
      variants(first: 1) { nodes { id } }
    }
  }
`;

const VARIANT_SKU_MUTATION = `#graphql
  mutation UpdateVariantSku($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) {
      userErrors { field message }
    }
  }
`;

// Letters, numbers and inner dashes: scans as a barcode and stays the same
// when lower-cased into the record handle.
const SELLER_PHOTOS_QUERY = `#graphql
  query SellerPhotos($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on MediaImage {
        id
        image { url }
      }
    }
  }
`;

const ITEM_NUMBER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,28}[A-Za-z0-9])?$/;

const UPSERT_MUTATION = `#graphql
  mutation UpsertMetaobject(
    $handle: MetaobjectHandleInput!
    $metaobject: MetaobjectUpsertInput!
  ) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject {
        id
        handle
        fields { key jsonValue }
      }
      userErrors { field message code }
    }
  }
`;

const DELETE_MUTATION = `#graphql
  mutation DeleteMetaobject($id: ID!) {
    metaobjectDelete(id: $id) {
      deletedId
      userErrors { field message code }
    }
  }
`;

const PRODUCT_LOCATION_QUERY = `#graphql
  query ProductLocation {
    primaryLocation: location { id isActive }
    locations(first: 50) {
      nodes {
        id
        name
        isActive
        fulfillsOnlineOrders
        shipsInventory
      }
    }
    publications(first: 50) {
      nodes {
        id
        name
      }
    }
  }
`;

const TAXONOMY_SEARCH_QUERY = `#graphql
  query SearchProductTaxonomy($search: String!) {
    taxonomy {
      categories(first: 30, search: $search) {
        nodes {
          id
          fullName
          isLeaf
          isArchived
        }
      }
    }
  }
`;

const SHOPIFY_FILES_QUERY = `#graphql
  query ConsignmentShopifyFiles($query: String) {
    files(first: 60, query: $query, sortKey: CREATED_AT, reverse: true) {
      nodes {
        ... on MediaImage {
          id
          alt
          createdAt
          image {
            url
            width
            height
          }
        }
      }
    }
  }
`;

const SHOPIFY_PRODUCTS_SEARCH_QUERY = `#graphql
  query SearchExistingShopifyProducts($query: String) {
    shop { name myshopifyDomain }
    products(first: 40, query: $query, sortKey: UPDATED_AT, reverse: true) {
      nodes {
        id
        title
        handle
        description
        vendor
        productType
        tags
        status
        featuredMedia {
          ... on MediaImage { id alt image { url } }
        }
        media(first: 10) {
          nodes {
            ... on MediaImage { id alt image { url } }
          }
        }
        variants(first: 1) { nodes { price } }
      }
    }
  }
`;

const PRODUCT_ORGANIZATION_QUERY = `#graphql
  query ConsignmentProductOrganization {
    shop { primaryDomain { url } }
    collections(first: 100, sortKey: TITLE) {
      nodes {
        id
        title
        handle
        ruleSet {
          appliedDisjunctively
        }
      }
    }
    productTags(first: 250) {
      nodes
    }
  }
`;



const CONSIGNMENT_COLLECTION_QUERY = `#graphql
  query ConsignmentCollection($identifier: CollectionIdentifierInput!) {
    collectionByIdentifier(identifier: $identifier) {
      id
      title
      handle
      ruleSet {
        appliedDisjunctively
        rules {
          column
          relation
          condition
        }
      }
    }
  }
`;

const CONSIGNMENT_COLLECTION_CREATE_MUTATION = `#graphql
  mutation CreateConsignmentCollection($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection {
        id
        title
        handle
        ruleSet {
          appliedDisjunctively
          rules {
            column
            relation
            condition
          }
        }
      }
      userErrors { field message }
    }
  }
`;

const CONSIGNMENT_COLLECTION_UPDATE_MUTATION = `#graphql
  mutation UpdateConsignmentCollection($input: CollectionInput!) {
    collectionUpdate(input: $input) {
      collection {
        id
        title
        handle
      }
      userErrors { field message }
    }
  }
`;

const CONSIGNMENT_COLLECTION_ADD_PRODUCT_MUTATION = `#graphql
  mutation AddConsignmentProductToCollection($id: ID!, $productIds: [ID!]!) {
    collectionAddProducts(id: $id, productIds: $productIds) {
      collection {
        id
      }
      userErrors { field message }
    }
  }
`;

const PRODUCT_SET_MUTATION = `#graphql
  mutation CreateConsignmentProduct($input: ProductSetInput!) {
    productSet(synchronous: true, input: $input) {
      product {
        id
        title
        status
      }
      userErrors { field message }
    }
  }
`;

const PRODUCT_UPDATE_MUTATION = `#graphql
  mutation ActivateConsignmentProduct($product: ProductUpdateInput!) {
    productUpdate(product: $product) {
      product {
        id
        status
      }
      userErrors { field message }
    }
  }
`;

const PRODUCT_DELETE_MUTATION = `#graphql
  mutation DeleteConsignmentProduct($input: ProductDeleteInput!) {
    productDelete(input: $input) {
      deletedProductId
      userErrors { field message }
    }
  }
`;

const PRODUCT_PUBLISH_MUTATION = `#graphql
  mutation PublishConsignmentResource($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
      publishable {
        ... on Product {
          id
          status
        }
        ... on Collection {
          id
          handle
        }
      }
      userErrors { field message }
    }
  }
`;

const METAFIELDS_SET_MUTATION = `#graphql
  mutation SetConsignmentPayoutMetafields($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
        namespace
        key
        jsonValue
      }
      userErrors { field message code }
    }
  }
`;

function values(node) {
  return Object.fromEntries(node.fields.map((field) => [field.key, field.jsonValue]));
}

function references(node) {
  return Object.fromEntries(
    node.fields
      .filter((field) => field.reference)
      .map((field) => [field.key, field.reference]),
  );
}

function mapConsignor(node) {
  const field = values(node);
  const details = parseConsignorDetails(field.notes);
  return {
    id: node.id,
    handle: node.handle,
    number: Number(field.number),
    firstName: field.first_name || '',
    lastName: field.last_name || '',
    phone: field.phone || '',
    email: field.email || '',
    dateJoined: field.date_joined || '',
    commissionPct: Number(field.commission_pct ?? 50),
    notes: details.notes,
    address: details.address,
    city: details.city,
    province: details.province,
    postalCode: details.postalCode,
    country: details.country || '',
    locationId: details.locationId || '',
    unsoldPreference: details.unsoldPreference || 'Please return',
    importKey: details.importKey || '',
    customerId: details.customerId || '',
    sellerStatus: details.sellerStatus || '',
    sellerAppliedAt: details.sellerAppliedAt || '',
    portalCustomerId: details.portalCustomerId || '',
    portalInvite: details.portalInvite || null,
    agreement: details.agreement || null,
    sellerApplication: details.sellerApplication,
  };
}

function shopifyDescriptionToPlainText(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&#x0*27;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mapItem(node) {
  const field = values(node);
  const reference = references(node);
  const photoReference = reference.photo;
  const productReference = reference.shopify_product;
  const storedStatus = field.status || 'Draft';
  const status = productReference?.status === 'ACTIVE' && storedStatus === 'Draft'
    ? 'Available'
    : storedStatus;
  const savedDetails = parseItemDetails(field.notes);
  return {
    id: node.id,
    handle: node.handle,
    itemNumber: field.item_number || node.handle,
    consignorId: field.consignor || '',
    dateReceived: field.date_received || '',
    consignmentTerm: field.consignment_term || '',
    expiryDate: field.expiry_date || '',
    expiryAction: field.expiry_action || '',
    category: field.category || '',
    type: field.item_type || '',
    description: field.description || '',
    size: field.size || '',
    condition: field.condition || '',
    price: Number(field.price || 0),
    commissionPct: Number(field.commission_pct ?? 50),
    status,
    photoId: photoReference?.id || field.photo || null,
    photo: photoReference?.image?.url || photoReference?.url || null,
    shopifyProductId: productReference?.id || field.shopify_product || null,
    shopifyProductTitle: productReference?.title || null,
    shopifyProductStatus: productReference?.status || null,
    takeOffers: !productSaysNoOffers(productReference),
    shopifyProductHandle: productReference?.handle || savedDetails.shopifyHandle || null,
    sku: productReference?.variants?.nodes?.[0]?.sku ?? savedDetails.sku ?? field.item_number ?? '',
    weight: productReference?.variants?.nodes?.[0]?.inventoryItem?.measurement?.weight?.value ?? savedDetails.weight ?? '',
    weightUnit: productReference?.variants?.nodes?.[0]?.inventoryItem?.measurement?.weight?.unit || savedDetails.weightUnit || 'KILOGRAMS',
    shopifyTitle: productReference?.title || field.shopify_title || savedDetails.shopifyTitle || '',
    shopifyPrice: Number(productReference?.variants?.nodes?.[0]?.price ?? field.shopify_price ?? savedDetails.shopifyPrice ?? field.price ?? 0),
    shopifyPhoto: productReference?.featuredMedia?.image?.url || null,
    shopifyMedia: (productReference?.media?.nodes || [])
      .filter((entry) => entry?.id && entry?.image?.url)
      .map((entry) => ({
        id: entry.id,
        url: entry.image.url,
        alt: entry.alt || '',
      })),
    shopifyCollections: (productReference?.collections?.nodes || []).map((entry) => ({
      id: entry.id,
      title: entry.title,
      handle: entry.handle,
    })),
    shopifyProductType: productReference?.productType || '',
    notes: savedDetails.notes,
    tags: productReference?.tags || (field.shopify_tags ? String(field.shopify_tags).split(',').map((tag) => tag.trim()).filter(Boolean) : savedDetails.tags),
    vendor: productReference?.vendor || field.shopify_vendor || savedDetails.vendor,
    brand: field.brand || savedDetails.brand,
    productDescription: shopifyDescriptionToPlainText(productReference?.descriptionHtml || field.shopify_description || savedDetails.productDescription),
    shopifyCategoryId: productReference?.category?.id || field.shopify_category_id || savedDetails.shopifyCategoryId,
    shopifyCategoryName: productReference?.category?.fullName || field.shopify_category_name || savedDetails.shopifyCategoryName,
    seoTitle: productReference ? (productReference.seo?.title || '') : (field.seo_title || savedDetails.seoTitle),
    seoDescription: productReference ? (productReference.seo?.description || '') : (field.seo_description || savedDetails.seoDescription),
    publishToPos: field.publish_to_pos !== false && field.publish_to_pos !== 'false',
    publishOnline: field.publish_online === true || field.publish_online === 'true' || savedDetails.publishOnline === true,
    payoutId: savedDetails.payoutId || '',
    payoutDate: savedDetails.payoutDate || '',
    payoutMethod: savedDetails.payoutMethod || '',
    payoutReference: savedDetails.payoutReference || '',
    payoutNote: savedDetails.payoutNote || '',
    payoutAmount: Number(savedDetails.payoutAmount || 0),
    payoutTotal: Number(savedDetails.payoutTotal || 0),
    payoutAdjustment: Number(savedDetails.payoutAdjustment || 0),
    // The shipping label the store bought for an online seller: comes off their payout.
    labelCost: labelCostOf({ details: savedDetails }),
    saleSource: savedDetails.saleSource || '',
    locationId: savedDetails.locationId || '',
    salePrice: field.sale_price == null ? null : Number(field.sale_price),
    dateSold: field.date_sold || null,
    orderName: field.order_name || null,
    orderId: field.order_id || null,
    paidOut: field.paid_out === true || field.paid_out === 'true',
    importKey: savedDetails.importKey || '',
    source: savedDetails.source || '',
    submittedAt: savedDetails.submittedAt || '',
    declineReason: savedDetails.declineReason || '',
    sellerPhotoIds: savedDetails.sellerPhotoIds || [],
    shipsFrom: savedDetails.shipsFrom || '',
    parcel: savedDetails.parcel,
    specifics: savedDetails.specifics || null,
    shipment: savedDetails.shipment || null,
    payoutCheck: savedDetails.payoutCheck || null,
    acceptOffers: savedDetails.acceptOffers === true,
    quantity: savedDetails.quantity || 1,
    unitsSold: savedDetails.unitsSold || 1,
    soldFrom: savedDetails.soldFrom || '',
    stockTaken: savedDetails.stockTaken || [],
  };
}

// Where an item's stock goes in Shopify:
// the item's own store, then the consignor's, then the Shopify default
// location. Only used when the product is first created.
function stockLocation(setup, item, consignor) {
  const active = (id) => setup.locations.find((entry) => entry.id === id && entry.isActive);
  if (item.locationId && active(item.locationId)) return active(item.locationId);
  if (consignor?.locationId && active(consignor.locationId)) return active(consignor.locationId);
  if (setup.primaryLocation?.isActive) return setup.primaryLocation;
  return setup.location;
}

function field(key, value) {
  if (value === undefined || value === null || value === '') return null;
  return { key, value: String(value) };
}

function cleanFields(fields) {
  return fields.filter(Boolean);
}

function calculateExpiryDate(receivedDate, term) {
  if (!receivedDate || !term || term === 'none') return null;
  const days = Number(term);
  if (!Number.isFinite(days) || days <= 0) return null;
  const date = new Date(`${receivedDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function safeHandle(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function assertNoErrors(payload, operation) {
  const errors = payload?.userErrors || [];
  if (errors.length) {
    throw new Error(`${operation}: ${errors.map((error) => error.message).join(', ')}`);
  }
}

const adminGraphql = askShopify;

async function recordProductPayoutAudit(admin, {
  item,
  consignor,
  amount,
  payoutId,
  payoutDate,
  method,
  reference,
  note,
  currencyCode,
}) {
  if (!item.shopifyProductId) return;

  const safeCurrency = currencyCode || 'CAD';
  const paidAmount = Number(amount || 0).toFixed(2);
  const consignorName = `${consignor.firstName} ${consignor.lastName}`.trim();
  const paymentReference = reference || payoutId;
  const details = [
    `Status: Paid`,
    `Paid to: ${consignorName} (#${consignor.number})`,
    `Amount: ${paidAmount} ${safeCurrency}`,
    `Method: ${method}`,
    `Payout date: ${payoutDate}`,
    `Payout reference: ${paymentReference}`,
    `Item: ${item.description || item.itemNumber} (${item.itemNumber})`,
    `Sale price: ${Number(item.salePrice ?? item.price ?? 0).toFixed(2)} ${safeCurrency}`,
    `Commission: ${Number(item.commissionPct ?? consignor.commissionPct ?? 0)}%`,
    item.orderName ? `Shopify order: ${item.orderName}` : '',
    note ? `Note: ${note}` : '',
  ].filter(Boolean).join('\n');
  const moneyValue = JSON.stringify({
    amount: paidAmount,
    currency_code: safeCurrency,
  });
  const storeCreditValue = JSON.stringify({
    amount: method === 'Store credit' ? paidAmount : '0.00',
    currency_code: safeCurrency,
  });

  const data = await adminGraphql(admin, METAFIELDS_SET_MUTATION, {
    metafields: [
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_status', type: 'single_line_text_field', value: 'Paid' },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_amount', type: 'money', value: moneyValue },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_method', type: 'single_line_text_field', value: method },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_date', type: 'date', value: payoutDate },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_reference', type: 'single_line_text_field', value: paymentReference },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_consignor', type: 'single_line_text_field', value: `${consignorName} (#${consignor.number})` },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_store_credit_amount', type: 'money', value: storeCreditValue },
      { ownerId: item.shopifyProductId, namespace: 'consignment', key: 'consignment_payout_details', type: 'multi_line_text_field', value: details },
    ],
  });
  assertNoErrors(data.metafieldsSet, 'Could not record payout details on the Shopify product');
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

// Item details from spreadsheet columns, named like the item's own fields
// (item_type, department, age_group, colours, ...). Only the ones that
// apply to the item's kind are kept. Null when none were given.
function importedSpecifics(row, category, sellerProgram) {
  const named = (sellerProgram?.categories || []).find((entry) => entry.name.toLowerCase() === String(category || '').toLowerCase());
  const kind = named?.kind || guessKind(category);
  const column = (key) => String(row[key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] ?? row[key] ?? '').trim();
  const specifics = { kind };
  let any = false;
  for (const fieldDef of specificFieldsFor(kind)) {
    let value = column(fieldDef.key === 'colours' ? 'colours' : fieldDef.key);
    if (!value && fieldDef.key === 'itemType') value = column('item_type');
    if (!value) continue;
    if (fieldDef.type === 'colours') {
      specifics.colours = value.split(/[|,]/).map((entry) => entry.trim()).filter((entry) => fieldDef.options.includes(entry)).slice(0, 2);
    } else if (fieldDef.type === 'money' || fieldDef.type === 'measure') {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) continue;
      specifics[fieldDef.key] = Math.round(number * 10) / 10;
    } else if (fieldDef.key === 'itemType') {
      // Any type the store uses, not only the suggested ones.
      const type = typeName(value.slice(0, 100), category);
      if (!type) continue;
      specifics.itemType = type;
    } else if (fieldDef.options) {
      if (!fieldDef.options.includes(value)) continue;
      specifics[fieldDef.key] = value;
    } else {
      specifics[fieldDef.key] = value.slice(0, fieldDef.max || 200);
    }
    any = true;
  }
  return any ? specifics : null;
}

// Type, Age and For picked on a form, added to the item's other details.
// Undefined when the form didn't send them, so nothing is changed.
function pickedSpecifics(input, category, sellerProgram, existing = null) {
  const keys = ['itemType', 'ageGroup', 'department'];
  if (!keys.some((key) => input?.[key] !== undefined)) return undefined;
  const sent = Object.fromEntries(keys.map((key) => [key, input[key]]));
  const picked = importedSpecifics(sent, category, sellerProgram);
  const others = Object.fromEntries(Object.entries(existing || {}).filter(([key]) => key !== 'kind' && !keys.includes(key)));
  if (!picked && !Object.keys(others).length) return null;
  const named = (sellerProgram?.categories || []).find((entry) => entry.name.toLowerCase() === String(category || '').toLowerCase());
  return { ...others, ...(picked || { kind: named?.kind || guessKind(category) }) };
}

const TAGS_ADD = `#graphql
  mutation ImportTagsAdd($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }
`;
const TAGS_REMOVE = `#graphql
  mutation ImportTagsRemove($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { userErrors { message } } }
`;

// A row for an item that was already imported: moves it to the row's
// category and type if they changed, and sets its Shopify brand (the
// row's brand, or the seller's shop name). Returns true if it changed
// anything.
// A brand that is just the store's own name (Shopify's default vendor) is
// treated as no brand, so a seller's item shows the seller's shop name.
function realBrand(value, shop, merchantName) {
  const text = String(value || '').trim();
  if (!text) return '';
  const handle = String(shop || '').replace(/\.myshopify\.com$/i, '').toLowerCase();
  const lower = text.toLowerCase();
  if ((handle && lower === handle) || (merchantName && lower === String(merchantName).trim().toLowerCase())) return '';
  return text;
}

async function moveImportedItem(admin, existing, consignor, row, current, shop) {
  const category = String(row.category || '').trim() || existing.category;
  const type = String(row.item_type || row.itemType || '').trim() || existing.type;
  const moved = category !== existing.category || type !== existing.type;
  const specifics = moved
    ? importedSpecifics(row, category, current.sellerProgram) || (existing.specifics ? { ...existing.specifics, itemType: type } : null)
    : null;
  const updated = { ...existing, category, type, ...(specifics ? { specifics } : {}) };
  if (moved) await upsert(admin, 'consignment_item', existing.handle, itemFields(updated));
  const productId = String(existing.shopifyProductId || '');
  if (!productId.startsWith('gid://shopify/Product/')) return moved;
  const vendor = String(row.brand || '').trim() || realBrand(existing.vendor, shop) || realBrand(existing.brand, shop)
    || (consignor?.sellerStatus === 'approved' ? consignor?.sellerApplication?.shopName : '') || '';
  if (moved) {
    const oldTag = categoryTag(existing.category);
    const newTag = categoryTag(category);
    if (oldTag && oldTag !== newTag) await adminGraphql(admin, TAGS_REMOVE, { id: productId, tags: [oldTag] }).catch(() => null);
    if (newTag) {
      const setup = await getProductSetup(admin);
      await ensureCategoryCollection(admin, newTag, setup.onlineStorePublication?.id, shop);
      await adminGraphql(admin, TAGS_ADD, { id: productId, tags: [newTag] });
    }
    await setItemProductFields(admin, productId, updated, consignor, shop);
  }
  await adminGraphql(admin, PRODUCT_UPDATE_MUTATION, {
    product: { id: productId, productType: type || category, ...(vendor ? { vendor } : {}) },
  }).catch(() => null);
  return true;
}

function itemFields(item, overrides = {}) {
  const value = { ...item, ...overrides };
  return [
    field('item_number', value.itemNumber),
    field('consignor', value.consignorId),
    field('date_received', value.dateReceived),
    field('consignment_term', value.consignmentTerm),
    field('expiry_date', value.expiryDate),
    field('expiry_action', value.expiryAction),
    field('category', value.category),
    field('item_type', value.type),
    field('description', value.description),
    field('size', value.size),
    field('condition', value.condition),
    field('price', Number(value.price || 0).toFixed(2)),
    field('commission_pct', value.commissionPct),
    field('status', value.status),
    field('brand', value.brand),
    field('photo', value.photoId),
    field('shopify_product', value.shopifyProductId),
    field('shopify_title', value.shopifyTitle),
    field('shopify_price', value.shopifyPrice === '' || value.shopifyPrice == null ? null : Number(value.shopifyPrice).toFixed(2)),
    field('shopify_description', value.productDescription),
    field('shopify_vendor', value.vendor),
    field('shopify_tags', Array.isArray(value.tags) ? value.tags.join(', ') : value.tags),
    field('shopify_category_id', value.shopifyCategoryId),
    field('shopify_category_name', value.shopifyCategoryName),
    field('seo_title', value.seoTitle),
    field('seo_description', value.seoDescription),
    field('publish_to_pos', value.publishToPos !== false),
    field('publish_online', value.publishOnline === true),
    field('notes', itemDetails(value)),
    field('sale_price', value.salePrice),
    field('date_sold', value.dateSold),
    field('order_name', value.orderName),
    field('order_id', value.orderId),
    field('paid_out', value.paidOut),
  ];
}

async function getProductSetup(admin) {
  const data = await adminGraphql(admin, PRODUCT_LOCATION_QUERY);
  const location = data.locations.nodes.find(
    (entry) => entry.isActive && entry.fulfillsOnlineOrders && entry.shipsInventory,
  ) || data.locations.nodes.find((entry) => entry.isActive);
  const posPublication = data.publications.nodes.find((entry) => {
    const name = String(entry.name || '').toLowerCase();
    return name.includes('point of sale') || name === 'pos';
  });
  const onlineStorePublication = data.publications.nodes.find((entry) => {
    const name = String(entry.name || '').toLowerCase();
    return name.includes('online store');
  });
  const metaPublication = data.publications.nodes.find((entry) => {
    const name = String(entry.name || '').toLowerCase();
    return name.includes('facebook') || name.includes('instagram') || name.includes('meta');
  });
  return {
    location,
    locations: data.locations.nodes,
    primaryLocation: data.primaryLocation,
    posPublication,
    onlineStorePublication,
    metaPublication,
  };

}

async function publishResource(admin, resourceId, publications, resourceName) {
  const publicationIds = publications
    .map((publication) => publication?.id)
    .filter(Boolean);
  if (!publicationIds.length) {
    throw new Error(
      `No Shopify sales channels were found for this ${resourceName}.`,
    );
  }
  const data = await adminGraphql(admin, PRODUCT_PUBLISH_MUTATION, {
    id: resourceId,
    input: publicationIds.map((publicationId) => ({ publicationId })),
  });
  assertNoErrors(data.publishablePublish, `Could not publish the Shopify ${resourceName}`);
}

async function ensureConsignmentCollection(admin, publications) {
  const existingData = await adminGraphql(admin, CONSIGNMENT_COLLECTION_QUERY, {
    identifier: { handle: 'consignment' },
  });
  let collection = existingData.collectionByIdentifier;

  if (!collection) {
    const createData = await adminGraphql(
      admin,
      CONSIGNMENT_COLLECTION_CREATE_MUTATION,
      {
        input: {
          title: 'Consignment',
          handle: 'consignment',
          descriptionHtml:
            '<p>Consignment products managed through Consignment Manager.</p>',
          ruleSet: {
            appliedDisjunctively: false,
            rules: [{
              column: 'TAG',
              relation: 'EQUALS',
              condition: 'Consignment',
            }],
          },
        },
      },
    );
    assertNoErrors(
      createData.collectionCreate,
      'Could not create the Consignment collection',
    );
    collection = createData.collectionCreate.collection;
  } else if (collection.ruleSet) {
    const rules = collection.ruleSet.rules || [];
    const hasConsignmentTagRule = (
      collection.ruleSet.appliedDisjunctively === false
      && rules.length === 1
      && rules[0].column === 'TAG'
      && rules[0].relation === 'EQUALS'
      && String(rules[0].condition).toLowerCase() === 'consignment'
    );

    if (!hasConsignmentTagRule) {
      const updateData = await adminGraphql(
        admin,
        CONSIGNMENT_COLLECTION_UPDATE_MUTATION,
        {
          input: {
            id: collection.id,
            ruleSet: {
              appliedDisjunctively: false,
              rules: [{
                column: 'TAG',
                relation: 'EQUALS',
                condition: 'Consignment',
              }],
            },
          },
        },
      );
      assertNoErrors(
        updateData.collectionUpdate,
        'Could not configure the Consignment collection',
      );
    }
  }

  if (!collection?.id) {
    throw new Error('Shopify did not return the Consignment collection.');
  }

  await publishResource(admin, collection.id, publications, 'collection');
  return {
    ...collection,
    isManual: !collection.ruleSet,
  };
}

async function addProductToManualCollection(admin, collectionId, productId) {
  const data = await adminGraphql(
    admin,
    CONSIGNMENT_COLLECTION_ADD_PRODUCT_MUTATION,
    {
      id: collectionId,
      productIds: [productId],
    },
  );
  assertNoErrors(
    data.collectionAddProducts,
    'Could not add the product to the Consignment collection',
  );
}

async function syncPosProduct(admin, item, consignor, merchantName, { consignment = true, shop = null } = {}) {
  const setup = await getProductSetup(admin);
  const { posPublication, onlineStorePublication, metaPublication } = setup;
  const location = stockLocation(setup, item, consignor);
  if (!location) {
    throw new Error(
      'No active Shopify location was found. Check Settings → Locations.',
    );
  }
  if (item.publishToPos !== false && !posPublication?.id) {
    throw new Error(
      'The Point of Sale sales channel is not available. Add Shopify POS, then try again.',
    );
  }
  if (item.publishMeta && !metaPublication?.id) {
    throw new Error(
      'Facebook & Instagram by Meta is not available. Connect the Meta sales channel or turn off Meta publishing.',
    );
  }
  const publishOnline = Boolean(item.publishOnline || item.publishMeta);
  if (publishOnline && !onlineStorePublication?.id) {
    throw new Error(
      'The Online Store sales channel is not available. Add Online Store or turn off online publishing.',
    );
  }
  const publications = [
    ...(item.publishToPos !== false ? [posPublication] : []),
    ...(publishOnline ? [onlineStorePublication] : []),
    ...(item.publishMeta ? [metaPublication] : []),
  ];
  if (!publications.length) {
    throw new Error(
      'Choose at least one Shopify sales channel: Point of Sale, Online Store, or Facebook & Instagram.',
    );
  }
  const collection = consignment
    ? await ensureConsignmentCollection(admin, publications)
    : null;

  const mediaIds = Array.isArray(item.media)
    ? item.media.map((entry) => entry?.id).filter(Boolean)
    : [];
  // Photos by web link (spreadsheet imports): Shopify downloads them.
  const photoLinks = Array.isArray(item.photoUrls)
    ? item.photoUrls.filter((url) => /^https:\/\/\S+$/i.test(String(url || ''))).slice(0, 10)
    : [];
  const files = mediaIds.length
    ? mediaIds.map((id) => ({ id }))
    : item.photoId
      ? [{ id: item.photoId }]
      : photoLinks.length
        ? photoLinks.map((url) => ({ originalSource: url, contentType: 'IMAGE', alt: String(item.shopifyTitle || item.description || '').slice(0, 200) }))
        : undefined;
  const listedTags = Array.isArray(item.tags)
    ? item.tags
    : String(item.tags || '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
  // Its category as a tag, so it lands in that category's store
  // collection (the store menu follows the categories).
  const itemCategoryTag = categoryTag(item.category);
  const customTags = itemCategoryTag && !listedTags.some((tag) => tag.toLowerCase() === itemCategoryTag.toLowerCase())
    ? [...listedTags, itemCategoryTag]
    : listedTags;
  if (itemCategoryTag) {
    await ensureCategoryCollection(admin, itemCategoryTag, onlineStorePublication?.id, shop);
  }
  if (item.weight !== '' && item.weight != null && (!Number.isFinite(Number(item.weight)) || Number(item.weight) < 0)) {
    throw new Error('Enter a valid weight of zero or greater.');
  }
  if (item.weightUnit && !['KILOGRAMS', 'GRAMS', 'POUNDS', 'OUNCES'].includes(item.weightUnit)) {
    throw new Error('Choose a valid weight unit.');
  }
  // Shopify's Product type is the item's type; its category's name when it
  // has none, as before.
  const productType = String(item.productType || item.specifics?.itemType || item.type || item.category || '').trim();
  const type = typeName(productType, item.category);
  const input = {
    ...(item.shopifyHandle ? { handle: String(item.shopifyHandle).trim() } : {}),
    ...(item.shopifyProductId ? { id: item.shopifyProductId } : {}),
    title: String(item.shopifyTitle || item.description || item.type || (consignment ? `Consignment item ${item.itemNumber}` : 'Shopify product')).trim(),
    descriptionHtml: item.productDescription
      ? `<p>${escapeHtml(item.productDescription).replaceAll('\n', '<br>')}</p>`
      : [
        `<p>${escapeHtml(item.description)}</p>`,
        item.condition ? `<p><strong>Condition:</strong> ${escapeHtml(item.condition)}</p>` : '',
        item.size ? `<p><strong>Size:</strong> ${escapeHtml(item.size)}</p>` : '',
      ].join(''),
    productType,
    // No brand: an online seller's item shows their shop name, never the
    // store's own name.
    vendor: realBrand(item.vendor, shop, merchantName) || realBrand(item.brand, shop, merchantName) || (consignor?.sellerStatus === 'approved' && consignor?.sellerApplication?.shopName) || merchantName || (consignment ? 'Consignment' : ''),
    // Merchants can save a product as Draft from the item page; anything
    // else (new items, imports) stays Active as before.
    status: item.shopifyStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE',
    tags: customTags,
    category: item.shopifyCategoryId || undefined,
    seo: { title: item.seoTitle || '', description: item.seoDescription || '' },
    files,
    productOptions: [{
      name: 'Title',
      position: 1,
      values: [{ name: 'Default Title' }],
    }],
    variants: [{
      optionValues: [{ optionName: 'Title', name: 'Default Title' }],
      price: Number(item.shopifyPrice ?? item.price ?? 0).toFixed(2),
      sku: String(item.sku ?? item.itemNumber ?? ''),
      inventoryPolicy: 'DENY',
      taxable: true,
      inventoryItem: {
        sku: String(item.sku ?? item.itemNumber ?? ''),
        ...(item.weight !== '' && item.weight != null ? { measurement: { weight: { value: Number(item.weight), unit: item.weightUnit || 'KILOGRAMS' } } } : {}),
        tracked: true,
        requiresShipping: true,
      },
      // Stock is set once, when the product is created. After that Shopify
      // owns it: re-syncing never adds stock back or moves it.
      ...(item.shopifyProductId ? {} : {
        inventoryQuantities: [{
          locationId: location.id,
          name: 'available',
          // A seller can list more than one of the same thing.
          quantity: Math.max(1, Math.floor(Number(item.quantity)) || 1),
        }],
      }),
    }],
  };

  const data = await adminGraphql(admin, PRODUCT_SET_MUTATION, { input });
  assertNoErrors(data.productSet, item.shopifyProductId ? 'Could not update the Shopify product' : 'Could not create the Shopify product');
  if (!data.productSet.product?.id) {
    throw new Error('Shopify did not return the new product.');
  }
  if (!item.shopifyProductId && collection?.isManual) {
    await addProductToManualCollection(
      admin,
      collection.id,
      data.productSet.product.id,
    );
  }

  const selectedCollectionIds = Array.isArray(item.collections)
    ? item.collections
        .filter(
          (entry) =>
            entry &&
            typeof entry === 'object' &&
            String(entry.id || '').startsWith('gid://shopify/Collection/') &&
            entry.isManual !== false,
        )
        .map((entry) => entry.id)
    : [];
  for (const collectionId of [...new Set(selectedCollectionIds)]) {
    if (collectionId === collection?.id) continue;
    await addProductToManualCollection(
      admin,
      collectionId,
      data.productSet.product.id,
    );
  }
  // Photo descriptions follow the title, so a renamed item's photos don't
  // keep describing it by its old name. The app has no separate photo
  // description to keep.
  const productTitle = String(item.shopifyTitle || item.description || '').trim().slice(0, 200);
  const staleAlt = (Array.isArray(item.media) ? item.media : [])
    .filter((entry) => String(entry?.id || '').startsWith('gid://shopify/MediaImage/') && String(entry.alt || '') !== productTitle);
  if (productTitle && staleAlt.length) {
    await adminGraphql(admin, `#graphql
      mutation photoAlt($files: [FileUpdateInput!]!) { fileUpdate(files: $files) { userErrors { message } } }`,
    { files: staleAlt.map((entry) => ({ id: entry.id, alt: productTitle })) }).catch(() => null);
  }
  await publishResource(admin, data.productSet.product.id, publications, 'product');
  // Condition, size, colour, flaws and the rest as their own fields, for
  // the product page's details table and the store's filters.
  await setItemProductFields(admin, data.productSet.product.id, { ...item, specifics: { ...(item.specifics || {}), itemType: type } }, consignor, shop);
  await showTypeInMenu(admin, item.category, type, shop, item.vendor || item.brand);
  return {
    ...data.productSet.product,
    locationId: item.shopifyProductId ? item.locationId || location.id : location.id,
  };
}

async function loadData(admin) {
  const data = await adminGraphql(admin, DATA_QUERY);
  const [consignorNodes, itemNodes] = await Promise.all([
    everyRecord(admin, MORE_CONSIGNORS_QUERY, { first: data.consignors }),
    everyRecord(admin, MORE_ITEMS_QUERY, { first: data.items }),
  ]);

  const { shop } = data;
  const locations = consignmentLocations(data.locations?.nodes);
  const { enabledIds } = resolveEnabledIds(locations, shop.locationsSetting?.value);
  const defaultLocationId = singleLocationId(enabledIds);
  // Consignors saved before a location was picked belong to the store's
  // only location, when it has just one.
  const consignors = consignorNodes
    .map(mapConsignor)
    .map((entry) => ({ ...entry, locationId: entry.locationId || defaultLocationId }));
  // An item in Shopify has the brand Shopify has, even if it was changed there.
  const notBrands = [shop.name, String(shop.myshopifyDomain || '').split('.')[0], ...consignors.map((entry) => entry.sellerApplication?.shopName)];
  const items = await withSellerPhotos(admin, itemNodes.map(mapItem).map((item) => ({
    ...item,
    brand: (item.shopifyProductId && shopifyBrand(item.vendor, notBrands)) || item.brand,
  })));

  return {
    shop: {
      name: shop.name,
      currencyCode: shop.currencyCode,
      weightUnit: weightUnitOf(shop.weightUnit),
      countryCode: shop.shopAddress?.countryCodeV2 || '',
      province: shop.shopAddress?.province || '',
    },
    locations: locations.map(({ id, name, isActive, countryCode, province }) => ({
      id, name, isActive, countryCode, province,
    })),
    enabledLocationIds: enabledIds,
    sellerProgram: parseSellerProgram(shop.sellerProgramSetting?.value),
    consignors,
    items: await withItemLocations(admin, items, consignors, locations, enabledIds),
  };
}

// Photos sellers posted with items still waiting for approval, so the
// Approve screen can show them. Approved items show their Shopify photos.
async function withSellerPhotos(admin, items) {
  const ids = [...new Set(
    items
      .filter((item) => item.status === SUBMITTED)
      .flatMap((item) => item.sellerPhotoIds || []),
  )];
  if (!ids.length) return items;
  const urls = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    try {
      const data = await adminGraphql(admin, SELLER_PHOTOS_QUERY, {
        ids: ids.slice(start, start + 100),
      });
      for (const node of data.nodes || []) {
        if (node?.id && node.image?.url) urls.set(node.id, node.image.url);
      }
    } catch (error) {
      console.error('Could not load seller photos', error);
    }
  }
  return items.map((item) => (item.status === SUBMITTED
    ? {
      ...item,
      sellerPhotos: (item.sellerPhotoIds || [])
        .map((id) => ({ id, url: urls.get(id) || null }))
        .filter((photo) => photo.url),
    }
    : item));
}

function consignorFields(consignor, overrides = {}) {
  const value = { ...consignor, ...overrides };
  return [
    field('number', value.number),
    field('first_name', value.firstName),
    field('last_name', value.lastName),
    field('phone', value.phone),
    field('email', value.email),
    field('date_joined', value.dateJoined),
    field('commission_pct', value.commissionPct),
    field('notes', consignorDetails(value)),
  ];
}

// Each item's store. Items in Shopify follow their stock, so moving stock in
// Shopify moves the item; other items use their saved store, then their
// consignor's. Names are only filled in when there's more than one store to
// tell apart, which keeps single-store screens unchanged.
async function withItemLocations(admin, items, consignors, locations, enabledIds) {
  const consignorLocation = new Map(consignors.map((entry) => [entry.id, entry.locationId]));
  const multiStore = enabledIds.length > 1;
  const stocked = multiStore ? await stockedLocations(admin, items) : new Map();
  const nameById = new Map(locations.map((location) => [location.id, location.name]));

  return items.map((item) => {
    const locationId = stocked.get(item.shopifyProductId)
      || item.locationId
      || consignorLocation.get(item.consignorId)
      || '';
    const show = multiStore || (locationId && !enabledIds.includes(locationId));
    return {
      ...item,
      locationId,
      locationName: show ? nameById.get(locationId) || '' : '',
    };
  });
}

// Product id → the location holding its stock, for items not yet sold.
async function stockedLocations(admin, items) {
  const ids = [...new Set(
    items
      .filter((item) => item.shopifyProductId && !isSold(item))
      .map((item) => item.shopifyProductId),
  )];
  const result = new Map();
  for (let start = 0; start < ids.length; start += 50) {
    try {
      const data = await adminGraphql(admin, STOCK_LOCATIONS_QUERY, {
        ids: ids.slice(start, start + 50),
      });
      for (const product of data.nodes || []) {
        const levels = product?.variants?.nodes?.[0]?.inventoryItem?.inventoryLevels?.nodes || [];
        const holding = levels.find((level) => (level.quantities?.[0]?.quantity || 0) > 0);
        if (product?.id && holding) result.set(product.id, holding.location.id);
      }
    } catch (error) {
      // Stock lookup is a nicety; fall back to saved stores if it fails.
      console.error('Could not read item stock locations', error);
    }
  }
  return result;
}

function singleLocationId(enabledIds) {
  return enabledIds.length === 1 ? enabledIds[0] : '';
}

// A store with one enabled location uses it for every consignor.
function withDefaultLocation(input, current) {
  return {
    ...input,
    locationId: input.locationId || singleLocationId(current.enabledLocationIds),
  };
}

async function upsert(admin, type, handle, fields) {
  const data = await adminGraphql(admin, UPSERT_MUTATION, {
    handle: { type, handle },
    metaobject: { fields: cleanFields(fields) },
  });
  assertNoErrors(data.metaobjectUpsert, 'Could not save Shopify data');
  return data.metaobjectUpsert.metaobject;
}

async function remove(admin, id) {
  const data = await adminGraphql(admin, DELETE_MUTATION, { id });
  assertNoErrors(data.metaobjectDelete, 'Could not delete Shopify data');
  return data.metaobjectDelete.deletedId;
}

// Marks sales paid, on the item and on its Shopify product.
async function savePayout(admin, current, {
  consignor, items, amounts, payoutId, payoutDate, method, adjustment = 0, reference = '', note = '', total,
}) {
  const payoutTotal = total ?? amounts.reduce((sum, amount) => sum + amount, 0) + adjustment;
  for (let index = 0; index < items.length; index += 1) {
    await recordProductPayoutAudit(admin, {
      item: items[index],
      consignor,
      amount: amounts[index],
      payoutId,
      payoutDate,
      method,
      reference,
      note,
      currencyCode: current.shop?.currencyCode,
    }).catch((error) => {
      // PayPal has already paid: the sale must be marked paid even if its
      // Shopify product is gone.
      if (method !== 'PayPal') throw error;
      console.error('Could not note a payout on the product', error);
    });
  }
  const savedItems = [];
  for (let index = 0; index < items.length; index += 1) {
    const saved = await upsert(admin, 'consignment_item', items[index].handle, itemFields(items[index], {
      paidOut: true,
      payoutId,
      payoutDate,
      payoutMethod: method,
      payoutReference: reference,
      payoutNote: note,
      payoutAmount: amounts[index],
      payoutTotal,
      payoutAdjustment: adjustment,
    }));
    savedItems.push(mapItem(saved));
  }
  return {
    payout: {
      id: payoutId,
      consignorId: consignor.id,
      date: payoutDate,
      method,
      reference,
      note,
      adjustment,
      total: payoutTotal,
      itemIds: items.map((item) => item.id),
    },
    items: savedItems,
  };
}

async function payListReply(admin, current) {
  const [{ rows, ordersFailed }, paypal, payments] = await Promise.all([
    unpaidSales(admin, current),
    paypalStatus(admin),
    openPayments(admin),
  ]);
  return { rows, ordersFailed, paypal, payments };
}

export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  return onStoreTime(admin, session.shop, () => load(request, admin, session));
}

async function load(request, admin, session) {
  try {
    const setup = await ensureMetaobjectsInstalled(admin);
    if (!setup.ok) {
      throw new Error(setup.errors.map((error) => error.message).join(', '));
    }
    const url = new URL(request.url);

    if (url.searchParams.get('publishing') === '1') {
      const [publishing, buttons, marketplace, program] = await Promise.all([
        getProductSetup(admin),
        getStoreButtons(admin).catch(() => null),
        hasMarketplace(admin, session?.shop).catch(() => false),
        getSellerProgram(admin).catch(() => null),
      ]);
      return Response.json({
        // Which products can take offers (Settings, Sell with us). null: the
        // plan has no offers, so the form doesn't mention them.
        offers: marketplace && buttons
          ? { own: buttons.settings.ownOffers, consigned: buttons.settings.offers }
          : null,
        // The store's categories, which its menu is made of.
        categories: program?.settings?.categories || [],
        metaInstalled: Boolean(publishing.metaPublication?.id),
        metaPublicationName: publishing.metaPublication?.name || '',
      });
    }

    if (url.searchParams.get('products') === '1') {
      const productsQuery = url.searchParams.get('productsQuery')?.trim() || '';
      const productsData = await adminGraphql(admin, SHOPIFY_PRODUCTS_SEARCH_QUERY, {
        query: productsQuery || null,
      });
      // Shopify fills in the store's own name as the vendor when there isn't
      // one. That isn't a brand, so it stays out of social captions.
      const ownNames = [productsData.shop?.name, productsData.shop?.myshopifyDomain?.split('.')[0]]
        .filter(Boolean).map((name) => name.toLowerCase());
      return Response.json({
        products: (productsData.products?.nodes || []).map((product) => ({
          id: product.id,
          title: product.title || '',
          handle: product.handle || '',
          description: product.description || '',
          vendor: ownNames.includes(String(product.vendor || '').trim().toLowerCase()) ? '' : product.vendor || '',
          productType: product.productType || '',
          tags: product.tags || [],
          status: product.status || '',
          price: product.variants?.nodes?.[0]?.price || '',
          media: (product.media?.nodes || [])
            .filter((entry) => entry?.image?.url)
            .map((entry) => ({
              id: entry.id,
              url: entry.image.url,
              alt: entry.alt || product.title || '',
            })),
          photo: product.featuredMedia?.image?.url || '',
        })),
      });
    }

    if (url.searchParams.get('types') === '1') {
      const program = await getSellerProgram(admin);
      return Response.json({ types: await storeProductTypes(admin, program?.settings?.categories || []) });
    }

    if (url.searchParams.get('brands') === '1') return Response.json({ brands: await storeBrands(admin) });

    if (url.searchParams.get('organization') === '1') {
      const organizationData = await adminGraphql(
        admin,
        PRODUCT_ORGANIZATION_QUERY,
      );

      return Response.json({
        collections: (organizationData.collections?.nodes || []).map((entry) => ({
          id: entry.id,
          title: entry.title,
          handle: entry.handle,
          isManual: !entry.ruleSet,
        })),
        tags: organizationData.productTags?.nodes || [],
        storefrontUrl: organizationData.shop?.primaryDomain?.url || '',
      });
    }

    if (url.searchParams.get('files') === '1') {
      const filesQuery = url.searchParams.get('filesQuery')?.trim() || '';
      const filesData = await adminGraphql(admin, SHOPIFY_FILES_QUERY, {
        query: filesQuery || null,
      });

      return Response.json({
        files: (filesData.files?.nodes || [])
          .filter((file) => file?.id && file?.image?.url)
          .map((file) => ({
            id: file.id,
            url: file.image.url,
            width: file.image.width || null,
            height: file.image.height || null,
            alt: file.alt || '',
            createdAt: file.createdAt || '',
          })),
      });
    }

    const taxonomySearch = url.searchParams.get('taxonomy')?.trim();
    if (taxonomySearch) {
      const taxonomyData = await adminGraphql(admin, TAXONOMY_SEARCH_QUERY, {
        search: taxonomySearch,
      });
      return Response.json({
        categories: (taxonomyData.taxonomy?.categories?.nodes || [])
          .filter((category) => !category.isArchived)
          .map((category) => ({
            id: category.id,
            name: category.fullName,
            isLeaf: category.isLeaf,
          })),
      });
    }
    const data = await loadData(admin);
    // Products listed before item details were saved as fields get them
    // once, in the background.
    // Then the types products have in Shopify go into the store menu.
    fillAllItemFieldsOnce(admin, data.items, data.consignors, session?.shop)
      .then(() => keepProductTypes(admin, data.sellerProgram?.categories || [], session?.shop, (data.consignors || []).map((consignor) => consignor.sellerApplication?.shopName).filter(Boolean)))
      .catch(() => null);
    return Response.json(data);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  return onStoreTime(admin, session.shop, () => act(request, admin, session));
}

async function act(request, admin, session) {
  try {
    const setup = await ensureMetaobjectsInstalled(admin);
    if (!setup.ok) {
      throw new Error(setup.errors.map((error) => error.message).join(', '));
    }
    const body = await request.json();
    const current = await loadData(admin);

    // The Free plan holds a set number of items for sale at a time.
    const roomLeft = async (adding) => {
      const limit = itemLimit(await getActivePlan(admin));
      if (!limit) return null;
      const forSale = current.items.filter((entry) => !entry.dateSold
        && !['Sold', 'Paid', 'Returned', 'Donated', 'Declined'].includes(entry.status)).length;
      if (forSale + adding <= limit) return null;
      return Response.json({
        error: `The Free plan holds up to ${limit} items for sale at a time, and you have ${forSale}. Upgrade under Pricing for no limit.`,
      }, { status: 402 });
    };

    if (request.method === 'POST' && body.operation === 'createConsignor') {
      const suggestedNumber = Math.max(0, ...current.consignors.map((entry) => entry.number)) + 1;
      const input = withDefaultLocation(body.consignor, current);
      const requestedNumber = Number(input.number);
      const nextNumber = Number.isInteger(requestedNumber) && requestedNumber > 0
        ? requestedNumber
        : suggestedNumber;
      if (current.consignors.some((entry) => entry.number === nextNumber)) {
        return Response.json({ error: `Consignor #${nextNumber} is already in use.` }, { status: 400 });
      }
      const handle = `consignor-${nextNumber}-${safeHandle(`${input.firstName}-${input.lastName}`)}`;
      const saved = await upsert(admin, 'consignor', handle, [
        field('number', nextNumber),
        field('first_name', input.firstName?.trim()),
        field('last_name', input.lastName?.trim()),
        field('phone', input.phone?.trim()),
        field('email', input.email?.trim()),
        field('date_joined', today()),
        field('commission_pct', Number(input.commissionPct) || 50),
        field('notes', consignorDetails(input)),
      ]);
      return Response.json(mapConsignor(saved));
    }

    if (request.method === 'PATCH' && body.operation === 'updateConsignor') {
      const existing = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!existing) {
        return Response.json({ error: 'Consignor not found' }, { status: 404 });
      }
      const input = withDefaultLocation(body.consignor, current);
      const requestedNumber = Number(input.number);
      const nextNumber = Number.isInteger(requestedNumber) && requestedNumber > 0
        ? requestedNumber
        : existing.number;
      if (nextNumber !== existing.number && current.consignors.some((entry) => entry.number === nextNumber)) {
        return Response.json({ error: `Consignor #${nextNumber} is already in use.` }, { status: 400 });
      }
      const saved = await upsert(admin, 'consignor', existing.handle, [
        field('number', nextNumber),
        field('first_name', input.firstName?.trim()),
        field('last_name', input.lastName?.trim()),
        field('phone', input.phone?.trim()),
        field('email', input.email?.trim()),
        field('date_joined', existing.dateJoined),
        field('commission_pct', Number(input.commissionPct) || 50),
        field('notes', consignorDetails({
          ...input,
          customerId: existing.customerId,
          sellerStatus: existing.sellerStatus,
          sellerAppliedAt: existing.sellerAppliedAt,
          portalCustomerId: existing.portalCustomerId,
          portalInvite: existing.portalInvite,
          agreement: existing.agreement,
          sellerApplication: existing.sellerApplication,
        })),
      ]);
      const updated = mapConsignor(saved);
      if (existing.customerId) {
        // A seller's details travel with all their products.
        const productIds = current.items
          .filter((entry) => entry.consignorId === existing.id && entry.source === 'seller' && entry.shopifyProductId)
          .map((entry) => entry.shopifyProductId);
        await setSellerProductFields(admin, productIds, updated, session?.shop);
        if (existing.sellerStatus === 'approved') await ensureSellerStore(admin, updated, productIds);
      }
      return Response.json(updated);
    }

    // An in-store consignor's private link to their own page on the store's
    // website, and turning that access off.
    if (request.method === 'POST' && ['inviteConsignor', 'disconnectConsignor'].includes(body.operation)) {
      const existing = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!existing) return Response.json({ error: 'Consignor not found' }, { status: 404 });
      if (body.operation === 'disconnectConsignor') {
        const saved = await upsert(admin, 'consignor', existing.handle, consignorFields(existing, { portalCustomerId: '', portalInvite: null }));
        return Response.json(mapConsignor(saved));
      }
      if (existing.portalCustomerId) {
        return Response.json({ error: 'This consignor already has a dashboard.' }, { status: 400 });
      }
      const { shop: domains } = await adminGraphql(admin, `query StoreAddress { shop { primaryDomain { url } } }`);
      const invite = newInvite();
      await upsert(admin, 'consignor', existing.handle, consignorFields(existing, { portalInvite: invite.saved }));
      return Response.json({
        url: `${domains.primaryDomain.url.replace(/\/$/, '')}/apps/sell/my-items?invite=${invite.token}`,
        expiresAt: invite.saved.expiresAt,
      });
    }

    if (request.method === 'POST' && body.operation === 'importData') {
      const kind = body.kind;
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!['consignors', 'items'].includes(kind) || !rows.length) {
        return Response.json({ error: 'Choose a valid CSV file with at least one row.' }, { status: 400 });
      }
      const incomingForSale = rows.filter((row) => {
        const rawStatus = String(row.status || '').trim();
        const sold = rawStatus === 'Sold' || Boolean(String(row.sale_date || row.date_sold || '').trim());
        const hasItem = String(row.item_description || row.description || row.title || '').trim();
        return hasItem && !sold && !['Returned', 'Donated'].includes(rawStatus);
      }).length;
      const full = await roomLeft(incomingForSale);
      if (full) return full;

      const text = (value) => String(value ?? '').trim();
      const normalizeEmail = (value) => text(value).toLowerCase();
      const normalizePhone = (value) => text(value).replace(/\D/g, '');
      const normalizeKey = (value) => safeHandle(text(value));
      const asBoolean = (value) => ['true', 'yes', '1', 'paid'].includes(text(value).toLowerCase());
      const optionalNumber = (value) => {
        if (text(value) === '') return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
      };
      const wantsShopifyProduct = (row) => asBoolean(
        row.create_shopify_product ?? row.createShopifyProduct,
      );
      const importedShopifyFields = (row, fallbackPrice) => {
        const rawTags = text(row.shopify_tags ?? row.shopifyTags);
        return {
          shopifyTitle: text(row.shopify_title ?? row.shopifyTitle),
          shopifyPrice: optionalNumber(row.shopify_price ?? row.shopifyPrice) ?? Number(fallbackPrice || 0),
          productDescription: text(row.shopify_description ?? row.shopifyDescription),
          vendor: text(row.shopify_vendor ?? row.shopifyVendor),
          tags: rawTags.split(/[|,]/).map((tag) => tag.trim()).filter(Boolean),
          shopifyCategoryId: text(row.shopify_category_id ?? row.shopifyCategoryId),
          shopifyCategoryName: text(row.shopify_category_name ?? row.shopifyCategoryName),
          seoTitle: text(row.seo_title ?? row.seoTitle),
          seoDescription: text(row.seo_description ?? row.seoDescription),
          publishToPos: asBoolean(row.publish_to_pos ?? row.publishToPos),
          publishOnline: asBoolean(row.publish_online ?? row.publishOnline),
        };
      };

      // Combined imports always create/match consignors and consignment items.
      // Tier 1 remains manual-only. Tier 2 can additionally create and link
      // Shopify products when create_shopify_product is true.
      if (kind === 'consignors') {
        const grouped = new Map();
        rows.forEach((row, index) => {
          const firstName = text(row.first_name || row.firstName);
          const lastName = text(row.last_name || row.lastName);
          const email = normalizeEmail(row.email);
          const phone = text(row.phone);
          const suppliedKey = normalizeKey(row.consignor_import_key || row.consignorImportKey);
          const importKey = suppliedKey || normalizeKey(`${firstName}-${lastName}-${email || normalizePhone(phone)}`);
          if (!firstName || !lastName) throw new Error(`Row ${index + 2}: first and last name are required.`);
          if (!importKey) throw new Error(`Row ${index + 2}: consignor_import_key, email, or phone is required.`);
          if (!grouped.has(importKey)) grouped.set(importKey, []);
          grouped.get(importKey).push({ row, index, firstName, lastName, email, phone, importKey });
        });

        const existingByKey = new Map(current.consignors.filter((c) => c.importKey).map((c) => [normalizeKey(c.importKey), c]));
        const existingByEmail = new Map(current.consignors.filter((c) => c.email).map((c) => [normalizeEmail(c.email), c]));
        const existingByPhone = new Map(current.consignors.filter((c) => c.phone).map((c) => [normalizePhone(c.phone), c]));
        let nextConsignorNumber = Math.max(0, ...current.consignors.map((entry) => Number(entry.number) || 0));
        const resolvedConsignors = new Map();
        let consignorsCreated = 0;
        let consignorsUpdated = 0;

        for (const [importKey, entries] of grouped) {
          const first = entries[0];
          const row = first.row;
          let existing = existingByKey.get(importKey)
            || (first.email ? existingByEmail.get(first.email) : null)
            || (normalizePhone(first.phone) ? existingByPhone.get(normalizePhone(first.phone)) : null);
          const number = existing?.number || ++nextConsignorNumber;
          const input = {
            number,
            firstName: first.firstName,
            lastName: first.lastName,
            phone: first.phone,
            email: text(row.email),
            address: text(row.address),
            city: text(row.city),
            province: text(row.province),
            postalCode: text(row.postal_code || row.postalCode),
            country: toCountryCode(text(row.country)) || existing?.country || '',
            locationId: existing?.locationId || singleLocationId(current.enabledLocationIds),
            dateJoined: text(row.date_joined || row.dateJoined) || today(),
            commissionPct: Number(row.commission_pct || row.commissionPct || existing?.commissionPct || 50),
            unsoldPreference: text(row.unsold_preference || row.unsoldPreference) || 'Please return',
            notes: text(row.consignor_notes || row.notes),
            importKey,
            customerId: existing?.customerId || '',
            sellerStatus: existing?.sellerStatus || '',
            sellerAppliedAt: existing?.sellerAppliedAt || '',
            portalCustomerId: existing?.portalCustomerId || '',
            portalInvite: existing?.portalInvite || null,
            agreement: existing?.agreement || null,
            sellerApplication: existing?.sellerApplication,
          };
          // seller_shop_name makes them an approved online seller with their
          // own shop page, the same as someone who signed up on the store.
          const sellerShopName = text(row.seller_shop_name || row.sellerShopName).slice(0, 60);
          if (sellerShopName) {
            input.sellerStatus = 'approved';
            input.sellerAppliedAt = existing?.sellerAppliedAt || new Date().toISOString();
            input.sellerApplication = cleanSellerApplication({
              ...(existing?.sellerApplication || {}),
              shopName: sellerShopName,
              shopHandle: existing?.sellerApplication?.shopHandle || cleanShopHandle(sellerShopName),
              bio: text(row.seller_bio || row.sellerBio) || existing?.sellerApplication?.bio || '',
              photoUrl: text(row.seller_photo_url || row.sellerPhotoUrl) || existing?.sellerApplication?.photoUrl || '',
              agreedAt: existing?.sellerApplication?.agreedAt || new Date().toISOString(),
            });
          }
          const handle = existing?.handle || `consignor-${number}-${safeHandle(`${input.firstName}-${input.lastName}`)}`;
          const saved = await upsert(admin, 'consignor', handle, [
            field('number', number), field('first_name', input.firstName), field('last_name', input.lastName),
            field('phone', input.phone), field('email', input.email), field('date_joined', input.dateJoined),
            field('commission_pct', input.commissionPct), field('notes', consignorDetails(input)),
          ]);
          const mapped = { ...mapConsignor(saved), sellerStatus: input.sellerStatus, sellerApplication: input.sellerApplication, city: input.city, province: input.province, dateJoined: input.dateJoined };
          resolvedConsignors.set(importKey, mapped);
          if (existing) consignorsUpdated += 1; else consignorsCreated += 1;
        }

        const allExistingItems = current.items;
        const existingItemKeys = new Set(allExistingItems.map((item) => normalizeKey(item.importKey)).filter(Boolean));
        const incomingItemKeys = new Set();
        const sequences = new Map();
        for (const consignor of resolvedConsignors.values()) {
          const max = allExistingItems
            .filter((entry) => entry.consignorId === consignor.id || entry.itemNumber.startsWith(`${consignor.number}-`))
            .reduce((value, entry) => Math.max(value, Number(entry.itemNumber.split('-').pop()) || 0), 0);
          sequences.set(consignor.id, max);
        }

        let itemsImported = 0;
        let itemsSkipped = 0;
        let itemsUpdated = 0;
        for (const [importKey, entries] of grouped) {
          const consignor = resolvedConsignors.get(importKey);
          for (const entry of entries) {
            const row = entry.row;
            const description = text(row.item_description || row.description || row.title);
            if (!description) continue; // consignor-only row
            const price = Number(row.price);
            if (!Number.isFinite(price) || price < 0) throw new Error(`Row ${entry.index + 2}: price must be a valid number.`);
            const itemImportKey = normalizeKey(row.item_import_key || row.itemImportKey || `${importKey}-${entry.index + 2}`);
            if (existingItemKeys.has(itemImportKey) && !incomingItemKeys.has(itemImportKey)) {
              // Already imported: a new category or type in the file moves it.
              incomingItemKeys.add(itemImportKey);
              const existingItem = allExistingItems.find((item) => normalizeKey(item.importKey) === itemImportKey);
              const moved = existingItem
                ? await moveImportedItem(admin, existingItem, consignor, row, current, session?.shop)
                : false;
              if (moved) itemsUpdated += 1; else itemsSkipped += 1;
              continue;
            }
            if (incomingItemKeys.has(itemImportKey)) {
              itemsSkipped += 1;
              continue;
            }
            incomingItemKeys.add(itemImportKey);
            const next = (sequences.get(consignor.id) || 0) + 1;
            sequences.set(consignor.id, next);
            const itemNumber = `${consignor.number}-${String(next).padStart(3, '0')}`;
            const rawStatus = text(row.status || 'Draft');
            const payoutStatus = text(row.payout_status || row.payoutStatus).toLowerCase();
            const paidOut = payoutStatus === 'paid' || asBoolean(row.paid_out ?? row.paidOut);
            const sold = paidOut || rawStatus.toLowerCase() === 'sold' || Boolean(text(row.sale_date || row.date_sold || row.dateSold));
            if (!['Draft', 'Available', 'Sold', 'Returned', 'Donated'].includes(rawStatus)) {
              throw new Error(`Row ${entry.index + 2}: status must be Draft, Available, Sold, Returned, or Donated.`);
            }
            const salePrice = optionalNumber(row.sale_price ?? row.salePrice);
            const commissionPct = Number(row.commission_pct || row.commissionPct || consignor.commissionPct || 50);
            const payoutAmount = sold ? ((salePrice ?? price) * commissionPct) / 100 : 0;
            const createShopifyProduct = wantsShopifyProduct(row);
            const status = sold
              ? 'Sold'
              : createShopifyProduct
                ? 'Available'
                : ['Returned', 'Donated'].includes(rawStatus)
                  ? rawStatus
                  : 'Draft';
            const shopify = importedShopifyFields(row, price);
            const isSeller = consignor.sellerStatus === 'approved';
            const photoUrls = text(row.photo_urls || row.photoUrls).split(/[|\s]+/).filter(Boolean);
            const specifics = importedSpecifics(row, text(row.category), current.sellerProgram);
            if (createShopifyProduct && isSeller) {
              // Sellers ship their own items: online only, never the counter.
              shopify.publishOnline = true;
              shopify.publishToPos = false;
              shopify.tags = [...shopify.tags.filter((tag) => !NOT_SELLER_ITEM_TAGS.includes(tag)), ...SELLER_ITEM_TAGS.filter((tag) => !shopify.tags.includes(tag))];
            }

            if (createShopifyProduct) {
              await requireTier2(admin);
              if (!shopify.shopifyTitle) shopify.shopifyTitle = description;
              if (!shopify.vendor) shopify.vendor = text(row.brand);
              if (!shopify.productDescription) {
                shopify.productDescription = [
                  description,
                  text(row.brand) ? `Brand: ${text(row.brand)}` : '',
                  text(row.size) ? `Size: ${text(row.size)}` : '',
                  text(row.condition) ? `Condition: ${text(row.condition)}` : '',
                  text(row.category) ? `Category: ${text(row.category)}` : '',
                ].filter(Boolean).join('\n');
              }
              if (!shopify.seoTitle) shopify.seoTitle = description;
              if (!shopify.seoDescription) {
                shopify.seoDescription = [
                  description,
                  text(row.brand) ? `Brand: ${text(row.brand)}` : '',
                  text(row.size) ? `Size: ${text(row.size)}` : '',
                  text(row.condition) ? `Condition: ${text(row.condition)}` : '',
                ].filter(Boolean).join(' · ').slice(0, 320);
              }
              if (!Number.isFinite(Number(shopify.shopifyPrice)) || Number(shopify.shopifyPrice) <= 0) {
                throw new Error(
                  `Row ${entry.index + 2}: shopify_price must be greater than 0 when create_shopify_product is true.`,
                );
              }
              if (!shopify.publishToPos && !shopify.publishOnline) {
                throw new Error(
                  `Row ${entry.index + 2}: set publish_to_pos or publish_online to true when create_shopify_product is true.`,
                );
              }
            }

            const value = {
              itemNumber,
              consignorId: consignor.id,
              locationId: consignor.locationId || '',
              dateReceived: text(row.date_received || row.dateReceived) || today(),
              consignmentTerm: text(row.consignment_term || row.consignmentTerm) || '',
              expiryDate: calculateExpiryDate(
                text(row.date_received || row.dateReceived) || today(),
                text(row.consignment_term || row.consignmentTerm) || '',
              ),
              expiryAction: text(row.expiry_action || row.expiryAction),
              category: text(row.category),
              type: text(row.item_type || row.itemType),
              description,
              size: text(row.size),
              condition: text(row.condition) || 'Good',
              price,
              commissionPct,
              status,
              brand: text(row.brand),
              notes: text(row.item_notes || row.notes),
              importKey: itemImportKey,
              ...(isSeller ? { source: 'seller', acceptOffers: asBoolean(row.accepts_offers ?? row.acceptsOffers) } : {}),
              ...(specifics ? { specifics } : {}),
              ...(createShopifyProduct ? shopify : {
                tags: [],
                vendor: '',
                productDescription: '',
                shopifyTitle: '',
                shopifyPrice: null,
                shopifyCategoryId: '',
                shopifyCategoryName: '',
                seoTitle: '',
                seoDescription: '',
                publishToPos: false,
                publishOnline: false,
              }),
              salePrice: sold ? (salePrice ?? price) : null,
              dateSold: sold ? (text(row.sale_date || row.date_sold || row.dateSold) || today()) : null,
              orderName: null,
              orderId: null,
              paidOut,
              payoutId: paidOut ? `imported-${itemNumber}` : '',
              payoutDate: paidOut ? (text(row.payout_date || row.payoutDate) || today()) : '',
              payoutMethod: paidOut ? (text(row.payout_method || row.payoutMethod) || 'Imported payment') : '',
              payoutReference: '',
              payoutNote: '',
              payoutAmount,
              payoutTotal: payoutAmount,
              payoutAdjustment: 0,
            };

            const itemHandle = safeHandle(itemNumber);
            let saved = await upsert(
              admin,
              'consignment_item',
              itemHandle,
              itemFields(value),
            );

            if (createShopifyProduct && !sold) {
              const productSource = {
                ...value,
                id: saved.id,
                handle: saved.handle,
                shopifyProductId: null,
              };
              const product = await syncPosProduct(
                admin,
                {
                  ...productSource,
                  photoUrls,
                  ...(isSeller && current.sellerProgram?.sellerLocationId ? { locationId: current.sellerProgram.sellerLocationId } : {}),
                },
                consignor,
                current.shop?.name,
                { consignment: !isSeller, shop: session?.shop },
              );
              if (isSeller) {
                await setSellerProductFields(admin, [product.id], consignor, session?.shop);
                await ensureSellerStore(admin, consignor, [product.id]);
                if (current.sellerProgram?.sellerLocationId) {
                  const moved = await moveSellerStock(admin, product.id, current.sellerProgram.sellerLocationId).catch(() => ({}));
                  if (moved.moved || moved.reason === 'already there') product.locationId = current.sellerProgram.sellerLocationId;
                }
              }
              saved = await upsert(
                admin,
                'consignment_item',
                itemHandle,
                itemFields(value, {
                  shopifyProductId: product.id,
                  locationId: product.locationId,
                  status: 'Available',
                }),
              );
            }

            itemsImported += 1;
          }
        }
        for (const consignor of resolvedConsignors.values()) {
          if (consignor.sellerStatus === 'approved') await ensureSellerStore(admin, consignor, []);
        }

        return Response.json({
          imported: consignorsCreated + consignorsUpdated,
          consignorsCreated,
          consignorsUpdated,
          itemsImported,
          itemsSkipped,
          itemsUpdated,
        });
      }

      // Item-only imports remain supported. Match the consignor using an import key,
      // email, phone, or the fixed consignor number used by the consignor profile page.
      const consignorByKey = new Map(current.consignors.filter((c) => c.importKey).map((c) => [normalizeKey(c.importKey), c]));
      const consignorByEmail = new Map(current.consignors.filter((c) => c.email).map((c) => [normalizeEmail(c.email), c]));
      const consignorByPhone = new Map(current.consignors.filter((c) => c.phone).map((c) => [normalizePhone(c.phone), c]));
      const consignorByNumber = new Map(current.consignors.map((entry) => [Number(entry.number), entry]));
      const existingItemKeys = new Set(current.items.map((item) => normalizeKey(item.importKey)).filter(Boolean));
      const existingItemNumbers = new Set(current.items.map((entry) => String(entry.itemNumber)));
      const incomingKeys = new Set();
      const sequences = new Map();
      for (const consignor of current.consignors) {
        const max = current.items.filter((entry) => entry.consignorId === consignor.id || entry.itemNumber.startsWith(`${consignor.number}-`))
          .reduce((value, entry) => Math.max(value, Number(entry.itemNumber.split('-').pop()) || 0), 0);
        sequences.set(consignor.id, max);
      }
      let itemsImported = 0;
      for (const [index, row] of rows.entries()) {
        const consignor = consignorByKey.get(normalizeKey(row.consignor_import_key || row.consignorImportKey))
          || consignorByEmail.get(normalizeEmail(row.email || row.consignor_email))
          || consignorByPhone.get(normalizePhone(row.phone || row.consignor_phone))
          || consignorByNumber.get(Number(row.consignor_number || row.consignorNumber));
        if (!consignor) throw new Error(`Row ${index + 2}: consignor could not be matched by import key, email, phone, or number.`);
        const description = text(row.item_description || row.description || row.title);
        const price = Number(row.price);
        if (!description) throw new Error(`Row ${index + 2}: item description is required.`);
        if (!Number.isFinite(price) || price < 0) throw new Error(`Row ${index + 2}: price must be a valid number.`);
        const itemImportKey = normalizeKey(row.item_import_key || row.itemImportKey || `${consignor.importKey || consignor.number}-${index + 2}`);
        if (existingItemKeys.has(itemImportKey) || incomingKeys.has(itemImportKey)) continue;
        incomingKeys.add(itemImportKey);
        const next = (sequences.get(consignor.id) || 0) + 1;
        sequences.set(consignor.id, next);
        const itemNumber = `${consignor.number}-${String(next).padStart(3, '0')}`;
        if (existingItemNumbers.has(itemNumber)) throw new Error(`Row ${index + 2}: generated item number ${itemNumber} already exists.`);
        const rawStatus = text(row.status || 'Draft');
        const sold = rawStatus === 'Sold' || Boolean(text(row.sale_date || row.date_sold));
        const status = sold
          ? 'Sold'
          : ['Returned', 'Donated'].includes(rawStatus)
            ? rawStatus
            : 'Draft';
        const paidOut = text(row.payout_status).toLowerCase() === 'paid';
        await upsert(admin, 'consignment_item', safeHandle(itemNumber), itemFields({
          itemNumber, consignorId: consignor.id, dateReceived: text(row.date_received) || today(),
          category: text(row.category), type: '', description, size: text(row.size),
          condition: text(row.condition) || 'Good', price,
          commissionPct: Number(row.commission_pct || consignor.commissionPct || 50),
          status, brand: text(row.brand), notes: text(row.item_notes || row.notes),
          importKey: itemImportKey, tags: [], vendor: '', productDescription: '', shopifyTitle: '',
          salePrice: sold ? (optionalNumber(row.sale_price) ?? price) : null,
          dateSold: sold ? (text(row.sale_date || row.date_sold) || today()) : null,
          paidOut, payoutId: paidOut ? `imported-${itemNumber}` : '', payoutDate: paidOut ? today() : '',
          payoutMethod: paidOut ? 'Imported payment' : '', payoutAmount: 0, payoutTotal: 0, payoutAdjustment: 0,
        }));
        itemsImported += 1;
      }
      return Response.json({ imported: itemsImported, itemsImported });
    }

    if (request.method === 'DELETE' && body.operation === 'deleteConsignor') {
      const consignor = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!consignor) {
        return Response.json({ error: 'Consignor not found' }, { status: 404 });
      }
      const linkedItems = current.items.filter((item) => item.consignorId === consignor.id);
      if (linkedItems.length && !body.withItems) {
        return Response.json(
          { error: `Delete this consignor’s ${linkedItems.length} item${linkedItems.length === 1 ? '' : 's'} first.` },
          { status: 400 },
        );
      }
      // Deleting a consignor with their items: each item's Shopify product,
      // the item, and offers and questions on their items go too.
      for (const item of linkedItems) {
        if (item.shopifyProductId) {
          const deleted = await adminGraphql(admin, PRODUCT_DELETE_MUTATION, { input: { id: item.shopifyProductId } });
          const errors = deleted.productDelete?.userErrors || [];
          if (errors.length && !errors.some((error) => /not exist|not found/i.test(error.message))) {
            throw new Error(errors.map((error) => error.message).join(', '));
          }
        }
        await remove(admin, item.id);
      }
      if (body.withItems) {
        for (const type of ['jci_offer', 'jci_question']) {
          for (const id of await consignorRecordIds(admin, type, consignor.id)) await remove(admin, id);
        }
      }
      await remove(admin, consignor.id);
      return Response.json({ deletedId: consignor.id, deletedItems: linkedItems.length });
    }

    if (request.method === 'POST' && body.operation === 'setSellerStatus') {
      if (!planAllows(await getActivePlan(admin), 'marketplace')) {
        return Response.json({ error: 'Approving sellers comes with the Marketplace plan.' }, { status: 403 });
      }
      const existing = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!existing || !existing.customerId) {
        return Response.json({ error: 'Seller not found' }, { status: 404 });
      }
      if (!['approved', 'declined', 'blocked'].includes(body.status)) {
        return Response.json({ error: 'Invalid seller status' }, { status: 400 });
      }
      const saved = await upsert(
        admin,
        'consignor',
        existing.handle,
        consignorFields(existing, { sellerStatus: body.status }),
      );
      const updated = mapConsignor(saved);
      if (body.status === 'approved') {
        // Their own page in the store, with any items they already have.
        const productIds = current.items
          .filter((entry) => entry.consignorId === existing.id && entry.shopifyProductId)
          .map((entry) => entry.shopifyProductId);
        await ensureSellerStore(admin, updated, productIds);
      }
      return Response.json(updated);
    }

    if (request.method === 'POST' && body.operation === 'approveSubmission') {
      if (!planAllows(await getActivePlan(admin), 'marketplace')) {
        return Response.json({ error: 'Approving sellers comes with the Marketplace plan.' }, { status: 403 });
      }
      await requireTier2(admin);
      const existing = current.items.find(
        (entry) => entry.id === body.itemId && entry.status === SUBMITTED,
      );
      if (!existing) {
        return Response.json({ error: 'That item is no longer waiting for approval.' }, { status: 404 });
      }
      const consignor = current.consignors.find((entry) => entry.id === existing.consignorId);
      if (!consignor) {
        return Response.json({ error: 'Seller not found' }, { status: 404 });
      }
      const edits = body.item || {};
      const title = String(edits.title ?? existing.shopifyTitle ?? existing.description ?? '').trim();
      const price = Number(edits.price ?? existing.price);
      const productDescription = String(edits.productDescription ?? sellerListing(existing).productDescription ?? '').trim();
      if (!title) {
        return Response.json({ error: 'Enter a title.' }, { status: 400 });
      }
      if (!Number.isFinite(price) || price <= 0) {
        return Response.json({ error: 'Enter a price greater than $0.00.' }, { status: 400 });
      }
      const parcel = cleanParcel(edits.parcel ?? existing.parcel);
      const parcelError = parcelProblem(parcel);
      if (parcelError) {
        return Response.json({ error: parcelError }, { status: 400 });
      }
      // The full listing the store checked on the Approve card. Anything
      // left blank is filled in from the item, so nothing goes live empty.
      const sent = edits.listing && typeof edits.listing === 'object' ? edits.listing : {};
      const defaults = sellerListing({ ...existing, shopifyTitle: title });
      const pick = (key) => {
        const value = sent[key];
        return value == null || (typeof value === 'string' && !value.trim()) ? defaults[key] : value;
      };
      const sentMedia = Array.isArray(sent.media)
        ? sent.media.filter((entry) => String(entry?.id || '').startsWith('gid://shopify/'))
        : [];
      const media = sentMedia.length
        ? sentMedia.map((entry) => ({ id: entry.id }))
        : (existing.sellerPhotoIds || []).filter(Boolean).map((id) => ({ id }));
      const tags = String(pick('tags') || '').split(',').map((tag) => tag.trim()).filter((tag) => tag && !NOT_SELLER_ITEM_TAGS.includes(tag));
      for (const tag of SELLER_ITEM_TAGS) if (!tags.includes(tag)) tags.push(tag);
      const seo = sellerSeo({
        title, brand: pick('vendor'), size: existing.size, condition: existing.condition,
        description: existing.productDescription,
      });
      const listing = {
        description: title,
        shopifyTitle: title,
        price,
        shopifyPrice: price,
        productDescription,
        vendor: pick('vendor'),
        productType: pick('productType'),
        tags,
        collections: Array.isArray(sent.collections) ? sent.collections : defaults.collections,
        shopifyCategoryId: String(sent.shopifyCategoryId || '').startsWith('gid://shopify/TaxonomyCategory/')
          ? sent.shopifyCategoryId
          : '',
        shopifyCategoryName: sent.shopifyCategoryId ? String(sent.shopifyCategoryName || '') : '',
        shopifyHandle: String(sent.shopifyHandle || '').trim(),
        seoTitle: String(sent.seoTitle || '').trim().slice(0, 70) || seo.seoTitle,
        seoDescription: String(sent.seoDescription || '').trim().slice(0, 320) || seo.seoDescription,
        photoId: media[0]?.id || existing.photoId,
        sku: existing.itemNumber,
        publishOnline: true,
        publishToPos: false,
        declineReason: '',
        parcel,
        // Shopify needs the weight to work out shipping at checkout. It goes
        // in using the store's own weight unit (Settings > General).
        weight: gramsToUnit(parcel.weightG, current.shop?.weightUnit),
        weightUnit: weightUnitOf(current.shop?.weightUnit),
      };
      if (existing.category) {
        // Put it in the store's hand-picked collection with the category's
        // name, if there is one. Smart collections can match on product type.
        const organization = await adminGraphql(admin, PRODUCT_ORGANIZATION_QUERY).catch(() => null);
        const named = (organization?.collections?.nodes || []).find(
          (entry) => !entry.ruleSet && entry.title.trim().toLowerCase() === existing.category.trim().toLowerCase(),
        );
        const chosen = Array.isArray(listing.collections) ? listing.collections : [];
        if (named && !chosen.some((entry) => entry?.id === named.id)) {
          listing.collections = [...chosen, { id: named.id, title: named.title, isManual: true }];
        }
      }
      if (!listing.shopifyCategoryId && existing.category) {
        // No Shopify category picked: use an exact match, never a guess.
        let match = null;
        for (const term of shopifyCategorySearches(existing.category, existing.specifics?.kind || guessKind(existing.category))) {
          const found = await adminGraphql(admin, TAXONOMY_SEARCH_QUERY, { search: term }).catch(() => null);
          match = exactShopifyCategory(found?.taxonomy?.categories?.nodes, term);
          if (match) break;
        }
        if (match) {
          listing.shopifyCategoryId = match.id;
          listing.shopifyCategoryName = match.fullName;
        }
      }
      // Sellers ship their own items, so they are sold online only, never at
      // the counter.
      const product = await syncPosProduct(
        admin,
        {
          ...existing,
          ...listing,
          media,
          // New seller products are stocked at the seller location (no
          // pickup) when the store has chosen one.
          locationId: current.sellerProgram?.sellerLocationId || existing.locationId,
          publishMeta: false,
          shopifyStatus: sent.shopifyStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE',
        },
        consignor,
        current.shop?.name,
        { consignment: false, shop: session?.shop },
      );
      await setPackedDimensions(admin, session, product.id, parcel, current.shop?.weightUnit);
      await setSellerProductFields(admin, [product.id], consignor, session?.shop);
      await ensureSellerStore(admin, consignor, [product.id]);
      if (current.sellerProgram?.sellerLocationId) {
        const moved = await moveSellerStock(admin, product.id, current.sellerProgram.sellerLocationId, existing.quantity);
        if (moved.moved || moved.reason === 'already there') product.locationId = current.sellerProgram.sellerLocationId;
      }
      const saved = await upsert(
        admin,
        'consignment_item',
        existing.handle,
        itemFields(existing, {
          ...listing,
          status: 'Available',
          dateReceived: today(),
          shopifyProductId: product.id,
          locationId: product.locationId,
        }),
      );
      return Response.json(mapItem(saved));
    }

    if (request.method === 'POST' && body.operation === 'declineSubmission') {
      if (!planAllows(await getActivePlan(admin), 'marketplace')) {
        return Response.json({ error: 'Approving sellers comes with the Marketplace plan.' }, { status: 403 });
      }
      const existing = current.items.find(
        (entry) => entry.id === body.itemId && entry.status === SUBMITTED,
      );
      if (!existing) {
        return Response.json({ error: 'That item is no longer waiting for approval.' }, { status: 404 });
      }
      const reason = String(body.reason || '').trim().slice(0, 500);
      if (!reason) {
        return Response.json({ error: 'Tell the seller why, so they can fix it.' }, { status: 400 });
      }
      const saved = await upsert(
        admin,
        'consignment_item',
        existing.handle,
        itemFields(existing, { status: DECLINED, declineReason: reason }),
      );
      return Response.json(mapItem(saved));
    }

    if (request.method === 'POST' && body.operation === 'createItems') {
      const full = await roomLeft(Array.isArray(body.items) ? body.items.length : 1);
      if (full) return full;
      const consignor = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!consignor) {
        return Response.json({ error: 'Consignor not found' }, { status: 404 });
      }

      let sequence = current.items
        .filter((entry) => entry.itemNumber.startsWith(`${consignor.number}-`))
        .reduce((max, entry) => Math.max(max, Number(entry.itemNumber.split('-').pop()) || 0), 0);

      const savedItems = [];
      for (const input of body.items) {
        sequence += 1;
        const itemNumber = `${consignor.number}-${String(sequence).padStart(3, '0')}`;
        const dateReceived = input.dateReceived || today();
        const consignmentTerm = input.consignmentTerm || '';
        const expiryDate = calculateExpiryDate(dateReceived, consignmentTerm);
        const specifics = pickedSpecifics(input, input.category, current.sellerProgram);
        let saved = await upsert(admin, 'consignment_item', itemNumber, [
          field('item_number', itemNumber),
          field('consignor', consignor.id),
          field('date_received', dateReceived),
          field('consignment_term', consignmentTerm),
          field('expiry_date', expiryDate),
          field('expiry_action', input.expiryAction || ''),
          field('category', input.category),
          field('item_type', ''),
          field('description', input.description?.trim()),
          field('size', input.size?.trim()),
          field('condition', input.condition),
          field('price', Number(input.price || 0).toFixed(2)),
          field('commission_pct', consignor.commissionPct),
          field('status', 'Draft'),
          field('brand', input.brand),
          field('notes', itemDetails({ ...input, type: '', locationId: consignor.locationId, specifics: specifics || undefined })),
        ]);
        savedItems.push(mapItem(saved));
      }
      return Response.json(savedItems);
    }

    if (request.method === 'PATCH' && body.operation === 'updateItem') {
      const existing = current.items.find((entry) => entry.id === body.itemId);
      if (!existing) {
        return Response.json({ error: 'Item not found' }, { status: 404 });
      }
      const input = body.item;
      const requestedNumber = String(input.itemNumber ?? existing.itemNumber).trim();
      const renumbering = requestedNumber !== existing.itemNumber;
      let handle = existing.handle;

      if (renumbering) {
        if (!ITEM_NUMBER_PATTERN.test(requestedNumber)) {
          return Response.json(
            { error: 'Item numbers can use letters, numbers and dashes only (up to 30 characters).' },
            { status: 400 },
          );
        }
        const newHandle = requestedNumber.toLowerCase();
        const taken = current.items.some(
          (entry) =>
            entry.id !== existing.id &&
            (String(entry.itemNumber || '').toLowerCase() === newHandle || entry.handle === newHandle),
        );
        if (taken) {
          return Response.json(
            { error: `Item number ${requestedNumber} is already used by another item.` },
            { status: 400 },
          );
        }
        const renamed = await adminGraphql(admin, ITEM_RENAME_MUTATION, {
          id: existing.id,
          handle: newHandle,
        });
        assertNoErrors(renamed.metaobjectUpdate, 'Could not change the item number');
        handle = renamed.metaobjectUpdate.metaobject.handle;
      }

      const specifics = pickedSpecifics(input, input.category, current.sellerProgram, existing.specifics);
      const saved = await upsert(
        admin,
        'consignment_item',
        handle,
        itemFields(existing, {
          ...(specifics === undefined ? {} : { specifics }),
          itemNumber: requestedNumber,
          ...(renumbering ? { sku: requestedNumber } : {}),
          dateReceived: input.dateReceived || existing.dateReceived || today(),
          consignmentTerm: input.consignmentTerm || '',
          expiryDate: calculateExpiryDate(
            input.dateReceived || existing.dateReceived || today(),
            input.consignmentTerm || '',
          ),
          expiryAction: input.expiryAction || '',
          category: input.category,
          description: input.description?.trim(),
          size: input.size?.trim(),
          condition: input.condition,
          price: Number(input.price || 0).toFixed(2),
          notes: input.notes,
          brand: input.brand,
          ...(existing.shopifyProductId && input.brand ? { vendor: input.brand } : {}),
          type: '',
        }),
      );

      // For, Age, condition and size are fields on the product too: the
      // store's tiles and filters read them there.
      if (existing.shopifyProductId) await setItemDetailFields(admin, existing.shopifyProductId, existing, mapItem(saved), session?.shop);

      // Its type is Shopify's Product type, so a new one goes there too.
      const newType = input.itemType === undefined ? undefined : typeName(String(input.itemType).trim().slice(0, 100), input.category);
      if (newType !== undefined && existing.shopifyProductId && newType !== typeName(existing.shopifyProductType, existing.category)) {
        const typed = await adminGraphql(admin, PRODUCT_UPDATE_MUTATION, {
          product: { id: existing.shopifyProductId, productType: newType || input.category || '' },
        });
        assertNoErrors(typed.productUpdate, 'The item was saved, but its type could not be changed in Shopify');
        await setItemTypeField(admin, existing.shopifyProductId, newType, session?.shop);
        await showTypeInMenu(admin, existing.category, newType, session?.shop);
      }

      // Its brand is Shopify's vendor: the same. Without one, Shopify gets
      // the name it would have had when the product was made.
      if (input.brand !== undefined && existing.shopifyProductId) {
        const owner = current.consignors.find((entry) => entry.id === existing.consignorId);
        const vendor = realBrand(input.brand, session?.shop, current.shop.name)
          || (owner?.sellerStatus === 'approved' && owner?.sellerApplication?.shopName) || current.shop.name || 'Consignment';
        if (vendor !== existing.vendor && String(input.brand || '').trim() !== String(existing.brand || '').trim()) {
          const branded = await adminGraphql(admin, PRODUCT_UPDATE_MUTATION, { product: { id: existing.shopifyProductId, vendor } });
          assertNoErrors(branded.productUpdate, 'The item was saved, but its brand could not be changed in Shopify');
          await showTypeInMenu(admin, input.category || existing.category, '', session?.shop, input.brand);
        }
      }

      if (renumbering && existing.shopifyProductId) {
        const productData = await adminGraphql(admin, PRODUCT_FIRST_VARIANT_QUERY, {
          id: existing.shopifyProductId,
        });
        const variantId = productData.product?.variants?.nodes?.[0]?.id;
        if (variantId) {
          const skuData = await adminGraphql(admin, VARIANT_SKU_MUTATION, {
            productId: existing.shopifyProductId,
            variants: [{ id: variantId, inventoryItem: { sku: requestedNumber } }],
          });
          assertNoErrors(
            skuData.productVariantsBulkUpdate,
            'The item number changed, but the Shopify SKU could not be updated',
          );
        }
      }

      return Response.json(mapItem(saved));
    }

    if (request.method === 'POST' && body.operation === 'updateItemStatus') {
      const existing = current.items.find((entry) => entry.id === body.itemId);
      if (!existing) {
        return Response.json({ error: 'Item not found' }, { status: 404 });
      }

      const requestedStatus = body.status;
      if (!['Available', 'Sold', 'Paid'].includes(requestedStatus)) {
        return Response.json({ error: 'Invalid item status' }, { status: 400 });
      }

      const sold = requestedStatus === 'Sold' || requestedStatus === 'Paid';
      const paid = requestedStatus === 'Paid';
      const salePrice = sold ? Number(body.salePrice ?? existing.salePrice ?? existing.price ?? 0) : null;
      const dateSold = sold ? (body.dateSold || existing.dateSold || today()) : null;
      const payoutDate = paid ? (body.payoutDate || today()) : '';
      const payoutMethod = paid ? (body.payoutMethod || 'Manual payment') : '';
      const payoutAmount = paid
        ? itemEarnings({ ...existing, salePrice })
        : 0;

      // Sold outside Shopify (Facebook, in person…) while still listed on
      // Shopify: take it off sale there first, so it can't sell twice.
      const wasSold = existing.status === 'Sold' || Boolean(existing.dateSold);
      let stockTaken = sold ? existing.stockTaken : [];
      if (!sold && wasSold) {
        if (!canUndoSale(existing)) {
          return Response.json(
            { error: existing.paidOut
              ? 'The consignor was already paid for this sale, so it cannot be undone.'
              : 'This was sold through a Shopify order. Refund or cancel the order in Shopify instead.' },
            { status: 400 },
          );
        }
        if (existing.shopifyProductId) {
          const put = await restoreProductStock(admin, existing.shopifyProductId, {
            taken: existing.stockTaken, quantity: existing.quantity, locationId: existing.locationId,
          });
          if (!put.restored) {
            return Response.json(
              { error: `Could not put it back on sale in Shopify, so the sale was not undone: ${put.reason}` },
              { status: 502 },
            );
          }
        }
      }
      if (sold && !wasSold && existing.shopifyProductId && !existing.orderId) {
        const cleared = await clearProductStock(admin, existing.shopifyProductId);
        if (!cleared.cleared) {
          return Response.json(
            { error: `Could not take it off sale in Shopify, so it was not marked sold: ${cleared.reason}` },
            { status: 502 },
          );
        }
        stockTaken = cleared.taken || [];
      }

      const saved = await upsert(
        admin,
        'consignment_item',
        existing.handle,
        [...itemFields(existing, {
          status: sold ? 'Sold' : 'Available',
          salePrice,
          dateSold,
          orderName: sold ? existing.orderName : null,
          orderId: sold ? existing.orderId : null,
          saleSource: sold ? (existing.saleSource || 'Manual') : '',
          paidOut: paid,
          payoutId: paid ? (existing.payoutId || `manual-${Date.now()}`) : '',
          payoutDate,
          payoutMethod,
          payoutReference: paid ? (body.payoutReference || '') : '',
          payoutNote: paid ? (body.payoutNote || 'Marked paid from item screen') : '',
          payoutAmount,
          payoutTotal: payoutAmount,
          payoutAdjustment: 0,
          stockTaken,
        }),
        // Empty fields are left out above, which keeps their old value.
        ...(sold ? [] : ['sale_price', 'date_sold'].map((key) => ({ key, value: '' })))],
      );
      return Response.json(mapItem(saved));
    }

    if (request.method === 'POST' && body.operation === 'createShopifyProduct') {
      await requireTier2(admin);
      const productInput = body.product || {};
      const sellPrice = Number(productInput.shopifyPrice);
      if (!String(productInput.shopifyTitle || '').trim()) {
        return Response.json({ error: 'Enter a Shopify product title.' }, { status: 400 });
      }
      if (!Number.isFinite(sellPrice) || sellPrice <= 0) {
        return Response.json(
          { error: 'Enter a Shopify price greater than $0.00 before creating the product.' },
          { status: 400 },
        );
      }
      const productSource = {
        ...productInput,
        description: String(productInput.shopifyTitle || '').trim(),
        shopifyTitle: String(productInput.shopifyTitle || '').trim(),
        shopifyPrice: sellPrice,
        publishOnline: productInput.publishOnline === true,
        publishMeta: productInput.publishMeta === true,
        publishToPos: productInput.publishToPos !== false,
        // Offers on the store's own products are only taken when asked for.
        takeOffers: productInput.takeOffers === true,
        // Tags the product, which puts it in that part of the store menu.
        category: (current.sellerProgram?.categories || []).some((entry) => entry.name === productInput.category) ? productInput.category : '',
        specifics: null,
      };
      // Type, Age and For put it under those in the store menu.
      if (productSource.category) {
        productSource.specifics = pickedSpecifics({ ...productInput, itemType: productInput.productType ?? productInput.itemType }, productSource.category, current.sellerProgram) || null;
      }
      const product = await syncPosProduct(
        admin,
        productSource,
        null,
        current.shop?.name,
        { consignment: false, shop: session?.shop },
      );
      return Response.json({
        id: product.id,
        status: product.status || 'ACTIVE',
        title: product.title || productSource.shopifyTitle,
      });
    }

    if (request.method === 'POST' && body.operation === 'syncProduct') {
      await requireTier2(admin);
      const existing = current.items.find((entry) => entry.id === body.itemId);
      if (!existing) {
        return Response.json({ error: 'Consignment item not found' }, { status: 404 });
      }
      const consignor = current.consignors.find((entry) => entry.id === existing.consignorId);
      if (!consignor) {
        return Response.json({ error: 'Consignor not found' }, { status: 404 });
      }
      const productInput = body.product || {};
      const productSource = {
        ...existing,
        photoId: productInput.photoId || existing.photoId,
        photo: productInput.photo || existing.photo,
        media: Array.isArray(productInput.media)
          ? productInput.media
          : (existing.shopifyMedia || []),
        productType: productInput.productType === '' ? existing.category : productInput.productType || existing.shopifyProductType || existing.type || existing.category,
        collections: Array.isArray(productInput.collections)
          ? productInput.collections
          : (existing.shopifyCollections || []),
        tags: productInput.tags || '',
        vendor: productInput.vendor || '',
        productDescription: productInput.productDescription || '',
        shopifyTitle: String(productInput.shopifyTitle || existing.shopifyTitle || existing.description || existing.type || `Consignment item ${existing.itemNumber}`).trim(),
        shopifyPrice: productInput.shopifyPrice === '' || productInput.shopifyPrice == null
          ? (existing.shopifyPrice ?? existing.price)
          : Number(productInput.shopifyPrice),
        shopifyCategoryId: productInput.shopifyCategoryId || '',
        shopifyCategoryName: productInput.shopifyCategoryName || '',
        sku: productInput.sku ?? existing.sku ?? existing.itemNumber ?? '',
        weight: productInput.weight ?? existing.weight ?? '',
        weightUnit: productInput.weightUnit || existing.weightUnit || 'KILOGRAMS',
        shopifyHandle: productInput.shopifyHandle ?? existing.shopifyProductHandle ?? '',
        seoTitle: productInput.seoTitle || '',
        seoDescription: productInput.seoDescription || '',
        publishOnline: productInput.publishOnline === true,
        publishMeta: productInput.publishMeta === true,
        publishToPos: productInput.publishToPos !== false,
        shopifyStatus: productInput.shopifyStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE',
        takeOffers: typeof productInput.takeOffers === 'boolean' ? productInput.takeOffers : existing.takeOffers,
      };
      const sellPrice = Number(productSource.shopifyPrice ?? productSource.price);
      if (!Number.isFinite(sellPrice) || sellPrice <= 0) {
        return Response.json(
          { error: 'Enter a Shopify price greater than $0.00 before creating or updating the product.' },
          { status: 400 },
        );
      }
      productSource.shopifyPrice = sellPrice;
      if (existing.source === 'seller') {
        if (current.sellerProgram?.sellerLocationId) productSource.locationId = current.sellerProgram.sellerLocationId;
        // Sellers ship their own items: online only, never at the counter,
        // and they keep the tags that mark them as seller-shipped.
        productSource.publishToPos = false;
        productSource.publishOnline = true;
        const tags = String(productSource.tags || '').split(',').map((tag) => tag.trim()).filter((tag) => tag && !NOT_SELLER_ITEM_TAGS.includes(tag));
        for (const tag of SELLER_ITEM_TAGS) if (!tags.includes(tag)) tags.push(tag);
        productSource.tags = tags.join(', ');
      }
      const product = await syncPosProduct(admin, productSource, consignor, current.shop?.name, { consignment: existing.source !== 'seller', shop: session?.shop });
      if (existing.source === 'seller') {
        await setPackedDimensions(admin, session, product.id, existing.parcel, current.shop?.weightUnit);
        await setSellerProductFields(admin, [product.id], consignor, session?.shop);
        await ensureSellerStore(admin, consignor, [product.id]);
        if (current.sellerProgram?.sellerLocationId) {
          const moved = await moveSellerStock(admin, product.id, current.sellerProgram.sellerLocationId, existing.quantity);
          if (moved.moved || moved.reason === 'already there') product.locationId = current.sellerProgram.sellerLocationId;
        }
      }
      const saved = await upsert(
        admin,
        'consignment_item',
        existing.handle,
        itemFields(existing, {
          photoId: productSource.photoId,
          shopifyProductId: product.id,
          locationId: product.locationId,
          status: 'Available',
          tags: productSource.tags,
          vendor: productSource.vendor,
          brand: shopifyBrand(realBrand(productSource.vendor, session?.shop, current.shop.name), [consignor.sellerApplication?.shopName]) || existing.brand,
          productDescription: productSource.productDescription,
          shopifyTitle: productSource.shopifyTitle,
          shopifyPrice: productSource.shopifyPrice,
          shopifyCategoryId: productSource.shopifyCategoryId,
          shopifyCategoryName: productSource.shopifyCategoryName,
          sku: productSource.sku,
          weight: productSource.weight,
          weightUnit: productSource.weightUnit,
          shopifyHandle: productSource.shopifyHandle,
          seoTitle: productSource.seoTitle,
          seoDescription: productSource.seoDescription,
          publishOnline: productSource.publishOnline,
          // Online sellers keep their own answer on their form.
          ...(existing.source === 'seller' ? {} : {
            specifics: {
              kind: guessKind(existing.category),
              ...(existing.specifics || {}),
              itemType: typeName(productSource.productType, existing.category),
            },
          }),
        }),
      );
      return Response.json(mapItem(saved));
    }

    if (request.method === 'POST' && body.operation === 'recordPayout') {
      const consignor = current.consignors.find((entry) => entry.id === body.consignorId);
      if (!consignor) {
        return Response.json({ error: 'Consignor not found' }, { status: 404 });
      }

      const selectedIds = Array.isArray(body.itemIds) ? body.itemIds : [];
      const selected = current.items.filter((item) => selectedIds.includes(item.id));
      const ineligible = selected.filter(
        (item) => item.consignorId !== consignor.id
          || (!(item.status === 'Sold' || item.dateSold))
          || item.paidOut,
      );
      if (!selected.length || selected.length !== selectedIds.length || ineligible.length) {
        return Response.json(
          { error: 'Select one or more unpaid sold items for this consignor.' },
          { status: 400 },
        );
      }

      const locked = await lockedItemIds(admin);
      if (selected.some((item) => locked.has(item.id))) {
        return Response.json({ error: 'Some of these are already being paid with PayPal.' }, { status: 409 });
      }
      return Response.json(await savePayout(admin, current, {
        consignor,
        items: selected,
        amounts: selected.map((item) => itemEarnings(item, consignor.commissionPct)),
        payoutId: `payout-${consignor.number}-${Date.now()}`,
        payoutDate: body.payoutDate || today(),
        adjustment: Number(body.adjustment || 0),
        method: body.method || 'Other',
        reference: body.reference?.trim() || '',
        note: body.note?.trim() || '',
      }));
    }

    // The pay list: who can be paid now, what is waiting and why.
    if (request.method === 'POST' && body.operation === 'payList') {
      return Response.json(await payListReply(admin, current));
    }

    // Marks a sale delivered by hand, or holds its payout.
    if (request.method === 'POST' && body.operation === 'setPayoutCheck') {
      const item = current.items.find((entry) => entry.id === body.itemId);
      if (!item || !isSold(item) || item.paidOut) return Response.json({ error: 'Item not found' }, { status: 404 });
      if ((await lockedItemIds(admin)).has(item.id)) {
        return Response.json({ error: 'This is already being paid with PayPal.' }, { status: 409 });
      }
      const payoutCheck = { ...item.payoutCheck };
      if ('hold' in body) payoutCheck.hold = body.hold === true;
      if ('deliveredAt' in body) {
        if (body.deliveredAt && !/^\d{4}-\d{2}-\d{2}$/.test(body.deliveredAt)) return Response.json({ error: 'Choose a date.' }, { status: 400 });
        payoutCheck.deliveredAt = body.deliveredAt || '';
      }
      await upsert(admin, 'consignment_item', item.handle, itemFields(item, { payoutCheck }));
      return Response.json({ ok: true });
    }

    if (request.method === 'POST' && body.operation === 'setPayoutEmail') {
      const existing = current.consignors.find((entry) => entry.id === body.consignorId);
      const payoutEmail = String(body.email || '').trim();
      if (!existing) return Response.json({ error: 'Consignor not found' }, { status: 404 });
      if (payoutEmail && !isEmail(payoutEmail)) return Response.json({ error: 'Enter a full email address.' }, { status: 400 });
      await upsert(admin, 'consignor', existing.handle, consignorFields(existing, {
        sellerApplication: { ...existing.sellerApplication, payoutEmail },
      }));
      return Response.json({ ok: true });
    }

    if (request.method === 'POST' && body.operation === 'setShipDays') {
      const existing = current.consignors.find((entry) => entry.id === body.consignorId);
      const days = Number(body.days);
      if (!existing) return Response.json({ error: 'Consignor not found' }, { status: 404 });
      if (!Number.isInteger(days) || days < 0 || days > 30) return Response.json({ error: 'Choose 1 to 30 days.' }, { status: 400 });
      await upsert(admin, 'consignor', existing.handle, consignorFields(existing, {
        sellerApplication: { ...existing.sellerApplication, shipWithinDays: days },
      }));
      return Response.json({ ok: true });
    }

    // Pays everyone chosen on the pay list: with PayPal, or by marking them
    // paid when the store pays another way.
    if (request.method === 'POST' && body.operation === 'payMany') {
      const withPaypal = body.method === 'PayPal';
      const { rows } = await unpaidSales(admin, current);
      const locked = await lockedItemIds(admin);
      const payments = checkedPayments(body.payments, rows.filter((row) => !locked.has(row.itemId)), current.consignors, { needEmail: withPaypal });
      if (withPaypal) {
        const { unsure } = await sendPayouts(admin, {
          payments,
          currency: current.shop.currencyCode,
          storeName: current.shop.name,
          stillUnpaid: async (ids) => {
            const fresh = await loadData(admin);
            return ids.every((id) => fresh.items.some((item) => item.id === id && isSold(item) && !item.paidOut));
          },
        });
        return Response.json({ ok: true, unsure });
      }
      if (!['E-transfer', 'Cash', 'Cheque', 'Other'].includes(body.method)) return Response.json({ error: 'Choose how you paid.' }, { status: 400 });
      for (const payment of payments) {
        await savePayout(admin, current, {
          consignor: payment.consignor,
          items: payment.items.map((entry) => current.items.find((item) => item.id === entry.id)),
          amounts: payment.items.map((entry) => entry.amount),
          payoutId: `payout-${payment.consignor.number}-${Date.now()}`,
          payoutDate: /^\d{4}-\d{2}-\d{2}$/.test(body.payoutDate || '') ? body.payoutDate : today(),
          method: body.method,
        });
      }
      return Response.json({ ok: true });
    }

    if (request.method === 'POST' && body.operation === 'refreshPaypal') {
      const result = await refreshPayouts(admin, async (payment, reference) => {
        const consignor = current.consignors.find((entry) => entry.id === payment.consignorId);
        // Repeating this is fine: sales already marked paid are left alone.
        const open = payment.items
          .map((entry) => ({ amount: entry.amount, item: current.items.find((item) => item.id === entry.id) }))
          .filter((entry) => entry.item && !entry.item.paidOut);
        if (!consignor || !open.length) return;
        await savePayout(admin, current, {
          consignor,
          items: open.map((entry) => entry.item),
          amounts: open.map((entry) => entry.amount),
          total: payment.total,
          payoutId: payment.id,
          payoutDate: body.payoutDate && /^\d{4}-\d{2}-\d{2}$/.test(body.payoutDate) ? body.payoutDate : today(),
          method: 'PayPal',
          reference,
        });
      });
      return Response.json(result);
    }

    if (request.method === 'POST' && body.operation === 'clearPaypal') {
      await clearPayment(admin, String(body.paymentId || ''));
      return Response.json({ ok: true });
    }

    if (request.method === 'DELETE' && body.operation === 'deleteItem') {
      const existing = current.items.find((entry) => entry.id === body.itemId);
      if (!existing) {
        return Response.json({ error: 'Item not found' }, { status: 404 });
      }
      if (existing.shopifyProductId) {
        const deleted = await adminGraphql(admin, PRODUCT_DELETE_MUTATION, {
          input: { id: existing.shopifyProductId },
        });
        assertNoErrors(deleted.productDelete, 'Could not delete the linked Shopify product');
      }
      await remove(admin, body.itemId);
      return Response.json({ deletedId: body.itemId, deletedProductId: existing.shopifyProductId || null });
    }

    return Response.json({ error: 'Unsupported operation' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: error.status || 500 });
  }
}
