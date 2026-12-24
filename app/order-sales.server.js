// Recording a sale on a consignment item, from an order. Used by the
// orders/paid webhook and by the catch-up that finds sales the webhook missed.

const ITEM_QUERY = `#graphql
  query PaidConsignmentItem($handle: MetaobjectHandleInput!) {
    item: metaobjectByHandle(handle: $handle) {
      id
      handle
      fields {
        key
        jsonValue
        reference {
          ... on Product {
            id
            status
          }
        }
      }
    }
  }
`;

const ITEM_UPSERT_MUTATION = `#graphql
  mutation RecordConsignmentSale(
    $handle: MetaobjectHandleInput!
    $metaobject: MetaobjectUpsertInput!
  ) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject {
        id
        handle
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const PRODUCT_UPDATE_MUTATION = `#graphql
  mutation RetireSoldConsignmentProduct($product: ProductUpdateInput!) {
    productUpdate(product: $product) {
      product {
        id
        status
      }
      userErrors {
        field
        message
      }
    }
  }
`;

function values(fields = []) {
  return Object.fromEntries(fields.map((field) => [field.key, field.jsonValue]));
}

function references(fields = []) {
  return Object.fromEntries(
    fields
      .filter((field) => field.reference)
      .map((field) => [field.key, field.reference]),
  );
}

const STOCK_LEFT_QUERY = `#graphql
  query ConsignmentStockLeft($id: ID!) {
    product(id: $id) { id totalInventory }
  }
`;

// What the order paid for this line: each unit's price less its discount,
// times how many it bought.
export function salePrice(lineItem) {
  const quantity = Math.max(1, Number(lineItem.quantity) || 1);
  const unitPrice = Number(lineItem.price) || 0;
  const unitDiscount = (Number(lineItem.total_discount) || 0) / quantity;
  return (Math.max(0, unitPrice - unitDiscount) * quantity).toFixed(2);
}

function parsedNotes(rawValue) {
  try {
    const parsed = JSON.parse(rawValue || "");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// The handle of the sale record one order makes on a listing that has
// more than one: the item number, then the order's number.
export function saleRecordHandle(ticket, orderId) {
  const number = String(orderId || "").split("/").pop().replace(/[^0-9a-z]/gi, "");
  return `${String(ticket).toLowerCase()}-sale-${number}`;
}

// Fields copied from a listing onto one of its sale records.
const COPIED_FIELDS = [
  "item_number", "consignor", "date_received", "category", "item_type", "description",
  "size", "condition", "price", "commission_pct", "brand", "photo", "shopify_product",
  "shopify_title", "shopify_price",
];

// A listing with more than one: decides whether this order's units come
// off the listing as their own sale record (true) or end the listing.
async function splitsOff(admin, field, productId, orderId) {
  // The listing already ended with another order: this one is its own record.
  if (field.status === "Sold" && field.order_id && String(field.order_id) !== orderId) return true;
  if (!productId) return false;
  const data = await graphql(admin, STOCK_LEFT_QUERY, { id: productId }).catch(() => null);
  const left = data?.product?.totalInventory;
  return Number.isFinite(left) && left > 0;
}

// The day it sold, in the store's own time. A webhook's time carries the
// store's offset, so its date part is already right; the catch-up sync's
// times are UTC and come with the store's time zone.
export function saleDate(payload, now = new Date()) {
  const timestamp = String(payload.processed_at || payload.created_at || "");
  if (/^\d{4}-\d{2}-\d{2}T.*[+-]\d{2}:?\d{2}$/.test(timestamp)) return timestamp.slice(0, 10);
  const parsed = timestamp ? new Date(timestamp) : now;
  const date = Number.isNaN(parsed.getTime()) ? now : parsed;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: payload.time_zone || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function saleSource(payload) {
  const source = String(payload.source_name || payload.sourceName || "").trim().toLowerCase();

  if (source === "pos" || source.includes("point_of_sale") || source.includes("point of sale")) {
    return "POS";
  }
  if (source === "web" || source === "online_store" || source.includes("online")) {
    return "Online";
  }

  // Keep unknown Shopify mechanisms honest rather than incorrectly calling
  // them POS or Online.
  return "Shopify";
}

function itemDetailsWithSaleSource(rawValue, source) {
  const fallback = {
    schema: "consignment-product-details-v1",
    notes: "",
    tags: [],
    vendor: "",
    brand: "",
    productDescription: "",
    shopifyTitle: "",
    shopifyPrice: null,
    shopifyCategoryId: "",
    shopifyCategoryName: "",
    seoTitle: "",
    seoDescription: "",
    publishOnline: false,
    payoutId: "",
    payoutDate: "",
    payoutMethod: "",
    payoutReference: "",
    payoutNote: "",
    payoutAmount: 0,
    payoutTotal: 0,
    payoutAdjustment: 0,
    importKey: "",
  };

  if (!rawValue) {
    return JSON.stringify({ ...fallback, saleSource: source });
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (parsed?.schema === "consignment-product-details-v1") {
      return JSON.stringify({ ...fallback, ...parsed, saleSource: source });
    }
  } catch {
    // Older plain-text notes are preserved below.
  }

  return JSON.stringify({
    ...fallback,
    notes: String(rawValue),
    saleSource: source,
  });
}

function assertUserErrors(result, operation) {
  if (result?.userErrors?.length) {
    throw new Error(
      `${operation}: ${result.userErrors.map((error) => error.message).join(", ")}`,
    );
  }
}

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message).join(", "));
  }
  return payload.data;
}

export async function recordSoldItem(admin, payload, lineItem) {
  const ticket = String(lineItem.sku || "").trim();
  if (!ticket) {
    return { status: "ignored", reason: "missing SKU" };
  }

  const handle = {
    type: "consignment_item",
    handle: ticket.toLowerCase(),
  };
  const data = await graphql(admin, ITEM_QUERY, { handle });
  if (!data.item) {
    return { status: "ignored", ticket, reason: "not a consignment item" };
  }

  const field = values(data.item.fields);
  const reference = references(data.item.fields);
  const orderId = String(payload.admin_graphql_api_id || payload.id || "");
  const source = saleSource(payload);

  const alreadyRecorded =
    field.status === "Sold" && String(field.order_id || "") === orderId;

  const linkedId = reference.shopify_product?.id || (
    lineItem.product_id ? `gid://shopify/Product/${lineItem.product_id}` : null
  );
  const listed = Math.max(1, Math.floor(Number(parsedNotes(field.notes).quantity)) || 1);
  if (!alreadyRecorded && listed > 1) {
    const copyHandle = { type: "consignment_item", handle: saleRecordHandle(ticket, orderId) };
    const copied = await graphql(admin, ITEM_QUERY, { handle: copyHandle });
    if (copied.item) return { status: "already-recorded", ticket, saleSource: source };
    if (await splitsOff(admin, field, linkedId, orderId)) {
      const units = Math.max(1, Number(lineItem.quantity) || 1);
      const notes = JSON.parse(itemDetailsWithSaleSource(field.notes, source));
      const record = await graphql(admin, ITEM_UPSERT_MUTATION, {
        handle: copyHandle,
        metaobject: {
          fields: [
            ...COPIED_FIELDS
              .filter((key) => field[key] != null && field[key] !== "")
              .map((key) => ({ key, value: String(field[key]) })),
            { key: "status", value: "Sold" },
            { key: "sale_price", value: salePrice(lineItem) },
            { key: "date_sold", value: saleDate(payload) },
            { key: "order_name", value: String(payload.name || payload.order_number || "") },
            { key: "order_id", value: orderId },
            { key: "paid_out", value: "false" },
            {
              key: "notes",
              value: JSON.stringify({
                ...notes,
                quantity: units,
                unitsSold: units,
                soldFrom: data.item.handle,
                shipment: null,
                payoutId: "",
                payoutDate: "",
                payoutAmount: 0,
                payoutTotal: 0,
              }),
            },
          ],
        },
      });
      assertUserErrors(record.metaobjectUpsert, `Could not record sale for ${ticket}`);
      return { status: "sold", ticket, saleSource: source, split: true };
    }
  }

  if (!alreadyRecorded) {
    const sold = await graphql(admin, ITEM_UPSERT_MUTATION, {
      handle,
      metaobject: {
        fields: [
          { key: "status", value: "Sold" },
          { key: "sale_price", value: salePrice(lineItem) },
          { key: "date_sold", value: saleDate(payload) },
          { key: "order_name", value: String(payload.name || payload.order_number || "") },
          { key: "order_id", value: orderId },
          {
            key: "notes",
            value: JSON.stringify({
              ...JSON.parse(itemDetailsWithSaleSource(field.notes, source)),
              unitsSold: Math.max(1, Number(lineItem.quantity) || 1),
            }),
          },
          { key: "paid_out", value: "false" },
        ],
      },
    });
    assertUserErrors(sold.metaobjectUpsert, `Could not record sale for ${ticket}`);
  }

  const linkedProduct = reference.shopify_product;
  const productId = linkedId;
  if (productId && linkedProduct?.status !== "DRAFT") {
    const retired = await graphql(admin, PRODUCT_UPDATE_MUTATION, {
      product: {
        id: productId,
        status: "DRAFT",
      },
    });
    assertUserErrors(retired.productUpdate, `Could not archive product for ${ticket}`);
  }

  return {
    status: alreadyRecorded ? "already-recorded" : "sold",
    ticket,
    saleSource: source,
  };
}

