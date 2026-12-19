// A seller item's packed size, on its Shopify product, for shipping rates.

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

const PRODUCT_INVENTORY_ITEM_QUERY = `#graphql
  query ProductInventoryItem($id: ID!) {
    product(id: $id) { variants(first: 1) { nodes { inventoryItem { id } } } }
  }
`;

// Shopify's "Packed dimensions" box only exists in its January 2027 API,
// newer than the rest of the app uses, so this one update goes there
// directly. If it fails, the listing still goes live; the size is kept in
// JustConsignIn either way.
const PACKED_DIMENSIONS_API = '2027-01';
export async function setPackedDimensions(admin, session, productId, parcel, weightUnit) {
  try {
    if (!session?.shop || !session?.accessToken || !parcel?.lengthCm) return false;
    const data = await run(admin, PRODUCT_INVENTORY_ITEM_QUERY, { id: productId });
    const inventoryItemId = data.product?.variants?.nodes?.[0]?.inventoryItem?.id;
    if (!inventoryItemId) return false;
    const inches = ['POUNDS', 'OUNCES'].includes(weightUnit);
    const size = (cm) => Math.ceil((inches ? cm / 2.54 : cm) * 10) / 10;
    const response = await fetch(`https://${session.shop}/admin/api/${PACKED_DIMENSIONS_API}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': session.accessToken },
      body: JSON.stringify({
        query: `mutation SetPackedDimensions($id: ID!, $input: InventoryItemInput!) {
          inventoryItemUpdate(id: $id, input: $input) { userErrors { field message } }
        }`,
        variables: {
          id: inventoryItemId,
          input: {
            measurement: {
              packedDimensions: {
                length: size(parcel.lengthCm),
                width: size(parcel.widthCm),
                height: size(parcel.heightCm),
                unit: inches ? 'INCHES' : 'CENTIMETERS',
              },
            },
          },
        },
      }),
    });
    const payload = await response.json().catch(() => ({}));
    const problems = [...(payload.errors || []), ...(payload.data?.inventoryItemUpdate?.userErrors || [])];
    if (!response.ok || problems.length) {
      console.warn('Could not set packed dimensions', response.status, JSON.stringify(problems).slice(0, 500));
      return false;
    }
    return true;
  } catch (error) {
    console.warn('Could not set packed dimensions', error?.message);
    return false;
  }
}
