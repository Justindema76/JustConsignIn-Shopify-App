// Where seller-shipped items are stocked in Shopify.
//
// A seller's item is never in the store, so it must not be stocked at a
// store location that offers local pickup: the product page would say
// "Pickup available at ..." and checkout would offer pickup. The store
// picks a location with pickup off in Settings (for example one named
// "Shipped by sellers"), and seller items are stocked there.

import { randomUUID } from 'node:crypto';
import { addToSellerShipping } from './seller-shipping.server.js';

const LOCATIONS_QUERY = `#graphql
  query SellerStockLocations {
    locations(first: 100) {
      nodes {
        id
        name
        isActive
        fulfillmentService { id }
        localPickupSettingsV2 { pickupTime }
      }
    }
  }
`;

const LEVELS_QUERY = `#graphql
  query SellerStockLevels($id: ID!) {
    product(id: $id) {
      variants(first: 1) {
        nodes {
          inventoryItem {
            id
            inventoryLevels(first: 20) {
              nodes {
                id
                location { id }
                quantities(names: ["available", "committed", "on_hand"]) { name quantity }
              }
            }
          }
        }
      }
    }
  }
`;

const ACTIVATE_MUTATION = `#graphql
  mutation SellerStockActivate($inventoryItemId: ID!, $locationId: ID!, $key: String!) {
    inventoryActivate(inventoryItemId: $inventoryItemId, locationId: $locationId) @idempotent(key: $key) {
      inventoryLevel { id }
      userErrors { field message }
    }
  }
`;

const SET_MUTATION = `#graphql
  mutation SellerStockSet($input: InventorySetQuantitiesInput!, $key: String!) {
    inventorySetQuantities(input: $input) @idempotent(key: $key) {
      inventoryAdjustmentGroup { id }
      userErrors { field message code }
    }
  }
`;

const DEACTIVATE_MUTATION = `#graphql
  mutation SellerStockDeactivate($inventoryLevelId: ID!) {
    inventoryDeactivate(inventoryLevelId: $inventoryLevelId) {
      userErrors { field message }
    }
  }
`;

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const json = await response.json();
  if (json.errors?.length) throw new Error(json.errors.map((error) => error.message).join(', '));
  return json.data;
}

// Every active store location, with whether it offers local pickup.
// Returns null if Shopify won't say.
export async function getStockLocations(admin) {
  try {
    const data = await graphql(admin, LOCATIONS_QUERY);
    return (data.locations?.nodes || [])
      .filter((node) => node.isActive && !node.fulfillmentService)
      .map((node) => ({ id: node.id, name: node.name, pickup: Boolean(node.localPickupSettingsV2) }));
  } catch (error) {
    console.warn('Could not read locations for seller items', error?.message);
    return null;
  }
}

// The location seller items go to, if the store has chosen one that is
// still active. Null means none is set.
export function sellerStockLocation(program, locations) {
  const id = program?.sellerLocationId;
  if (!id) return null;
  return (locations || []).find((entry) => entry.id === id && entry.isActive !== false) || null;
}

const quantity = (level, name) => level.quantities.find((entry) => entry.name === name)?.quantity ?? 0;

// Moves a seller product's stock to the seller location and takes it off
// every other location, so no store shows it for pickup. Skips anything
// already sold or reserved by an order. Never throws: returns what
// happened so the caller can carry on.
// most: how many the seller listed. Without it, the stock is never more
// than the most any one location held, so stock counted twice is not added.
export async function moveSellerStock(admin, productId, locationId, most) {
  if (!productId || !locationId) return { moved: false, reason: 'no location' };
  // Buyers pay the seller shipping prices for it at checkout.
  await addToSellerShipping(admin, productId);
  try {
    const data = await graphql(admin, LEVELS_QUERY, { id: productId });
    const item = data.product?.variants?.nodes?.[0]?.inventoryItem;
    if (!item) return { moved: false, reason: 'no product' };
    const levels = item.inventoryLevels.nodes;
    const others = levels.filter((level) => level.location.id !== locationId);
    if (!others.length) return { moved: false, reason: 'already there' };
    if (others.some((level) => quantity(level, 'committed') > 0)) return { moved: false, reason: 'on an order' };

    let target = levels.find((level) => level.location.id === locationId);
    if (!target) {
      const activated = await graphql(admin, ACTIVATE_MUTATION, {
        inventoryItemId: item.id, locationId, key: randomUUID(),
      });
      const errors = activated.inventoryActivate?.userErrors || [];
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
      target = { id: activated.inventoryActivate.inventoryLevel.id, location: { id: locationId }, quantities: [] };
    }

    const stock = others.reduce((sum, level) => sum + Math.max(0, quantity(level, 'available')), 0)
      + Math.max(0, quantity(target, 'available'));
    const largest = Math.max(1, ...levels.map((level) => quantity(level, 'available')));
    const cap = Number(most) >= 1 ? Math.floor(Number(most)) : largest;
    const quantities = [
      { inventoryItemId: item.id, locationId, quantity: Math.min(stock, cap), changeFromQuantity: quantity(target, 'available') },
      ...others.map((level) => ({
        inventoryItemId: item.id, locationId: level.location.id, quantity: 0, changeFromQuantity: quantity(level, 'available'),
      })),
    ];
    const set = await graphql(admin, SET_MUTATION, {
      input: { name: 'available', reason: 'correction', quantities },
      key: randomUUID(),
    });
    const setErrors = set.inventorySetQuantities?.userErrors || [];
    if (setErrors.length) throw new Error(setErrors.map((error) => error.message).join(', '));

    for (const level of others) {
      const result = await graphql(admin, DEACTIVATE_MUTATION, { inventoryLevelId: level.id }).catch((error) => ({ error }));
      const problem = result.error?.message || (result.inventoryDeactivate?.userErrors || []).map((error) => error.message).join(', ');
      if (problem) console.warn('Could not take seller stock off a location', level.location.id, problem);
    }
    return { moved: true };
  } catch (error) {
    console.warn('Could not move seller stock', productId, error?.message);
    return { moved: false, reason: error?.message || 'error' };
  }
}

const SELLER_PRODUCTS_QUERY = `#graphql
  query SellerShippedProducts($after: String) {
    products(first: 100, after: $after, query: "tag:'Ships from seller'") {
      nodes { id }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Moves every seller-shipped product (tagged "Ships from seller") to the
// seller location. Used when the store chooses or changes that location.
export async function moveAllSellerStock(admin, locationId) {
  const result = { moved: 0, skipped: 0 };
  if (!locationId) return result;
  let after = null;
  for (let page = 0; page < 20; page += 1) {
    const data = await graphql(admin, SELLER_PRODUCTS_QUERY, { after }).catch(() => null);
    if (!data) break;
    for (const product of data.products.nodes) {
      const outcome = await moveSellerStock(admin, product.id, locationId);
      if (outcome.moved) result.moved += 1;
      else if (outcome.reason !== 'already there') result.skipped += 1;
    }
    if (!data.products.pageInfo.hasNextPage) break;
    after = data.products.pageInfo.endCursor;
  }
  return result;
}

// An item sold outside Shopify (Facebook, in person, another site): take
// its stock to 0 everywhere so nobody can buy it again on the store or at
// the counter. Returns what happened; never throws.
export async function clearProductStock(admin, productId) {
  if (!productId) return { cleared: false, reason: 'no product' };
  try {
    const data = await graphql(admin, LEVELS_QUERY, { id: productId });
    const item = data.product?.variants?.nodes?.[0]?.inventoryItem;
    if (!item) return { cleared: false, reason: 'no product' };
    const stocked = item.inventoryLevels.nodes.filter((level) => quantity(level, 'available') !== 0);
    if (!stocked.length) return { cleared: true, taken: [] };
    const set = await graphql(admin, SET_MUTATION, {
      input: {
        name: 'available',
        reason: 'correction',
        quantities: stocked.map((level) => ({
          inventoryItemId: item.id,
          locationId: level.location.id,
          quantity: 0,
          changeFromQuantity: quantity(level, 'available'),
        })),
      },
      key: randomUUID(),
    });
    const errors = set.inventorySetQuantities?.userErrors || [];
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
    return {
      cleared: true,
      // What to put back if the sale is undone.
      taken: stocked
        .filter((level) => quantity(level, 'available') > 0)
        .map((level) => ({ locationId: level.location.id, quantity: quantity(level, 'available') })),
    };
  } catch (error) {
    console.warn('Could not clear stock for an item sold elsewhere', productId, error?.message);
    return { cleared: false, reason: error?.message || 'error' };
  }
}

// A sale marked by mistake: put back what clearProductStock took. Without a
// record of that, puts the item's own quantity at one place it is stocked.
// Leaves it alone if some is for sale already. Never throws.
export async function restoreProductStock(admin, productId, { taken = [], quantity: count = 1, locationId = '' } = {}) {
  if (!productId) return { restored: false, reason: 'no product' };
  try {
    const data = await graphql(admin, LEVELS_QUERY, { id: productId });
    const item = data.product?.variants?.nodes?.[0]?.inventoryItem;
    if (!item) return { restored: false, reason: 'the product is no longer in Shopify' };
    const levels = item.inventoryLevels.nodes;
    if (levels.some((level) => quantity(level, 'available') > 0)) return { restored: true };
    const at = (id) => levels.find((level) => level.location.id === id);
    let back = taken.filter((entry) => at(entry.locationId) && Number(entry.quantity) > 0);
    if (!back.length) {
      const level = at(locationId) || levels[0];
      if (!level) return { restored: false, reason: 'it is not stocked at any location' };
      back = [{ locationId: level.location.id, quantity: Math.max(1, Math.floor(Number(count)) || 1) }];
    }
    const set = await graphql(admin, SET_MUTATION, {
      input: {
        name: 'available',
        reason: 'correction',
        quantities: back.map((entry) => ({
          inventoryItemId: item.id,
          locationId: entry.locationId,
          quantity: Number(entry.quantity),
          changeFromQuantity: quantity(at(entry.locationId), 'available'),
        })),
      },
      key: randomUUID(),
    });
    const errors = set.inventorySetQuantities?.userErrors || [];
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
    return { restored: true };
  } catch (error) {
    console.warn('Could not put stock back', productId, error?.message);
    return { restored: false, reason: error?.message || 'error' };
  }
}
