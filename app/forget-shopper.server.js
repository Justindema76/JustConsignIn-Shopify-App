// Erases a shopper from the app's records in the store when Shopify asks
// (customers/redact): their watch list and appointment requests are deleted, and their name, email,
// login and own words are taken off their offers and questions. The amounts,
// dates and items stay, because those are the store's sales records.

import { forgetBookings } from './booking.server.js';
import { forgetCustomer } from './consignor-portal.server.js';

const DEFINITION = `#graphql
  query ShopperRecordType($type: String!) { metaobjectDefinitionByType(type: $type) { id } }
`;
const PAGE = `#graphql
  query ShopperRecords($type: String!, $after: String) {
    metaobjects(type: $type, first: 250, after: $after) {
      nodes { id fields { key value } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const UPDATE = `#graphql
  mutation ForgetShopper($id: ID!, $metaobject: MetaobjectUpdateInput!) {
    metaobjectUpdate(id: $id, metaobject: $metaobject) { userErrors { message } }
  }
`;
const DELETE = `#graphql
  mutation DeleteShopperRecord($id: ID!) { metaobjectDelete(id: $id) { deletedId userErrors { message } } }
`;

// What is blanked on each kind of record. A watch list is only theirs, so
// the whole record goes.
const RECORDS = [
  { type: 'jci_watchlist', remove: true },
  { type: 'jci_offer', blank: { customer_id: '', email: '', name: 'Removed', note: '', checkout_url: '' } },
  { type: 'jci_question', blank: { customer_id: '', email: '', name: 'Removed', question: 'Removed', public: 'no', hidden: 'yes' } },
];

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  const errors = Object.values(payload.data || {}).flatMap((entry) => entry?.userErrors || []);
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  return payload.data;
}

async function theirRecords(admin, type, customerId) {
  // A store that never used the feature has no such records.
  const kind = await run(admin, DEFINITION, { type });
  if (!kind.metaobjectDefinitionByType) return [];
  const found = [];
  let after = null;
  do {
    const data = await run(admin, PAGE, { type, after });
    const page = data.metaobjects;
    found.push(...(page?.nodes || []).filter((node) => node.fields.some((field) => field.key === 'customer_id' && field.value === customerId)));
    after = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return found;
}

// Returns how many records were changed. Throws if any could not be, so
// Shopify sends the request again.
export async function forgetShopper(admin, customerIdValue, email = '') {
  const customerId = String(customerIdValue || '');
  // Bookings are made without signing in, so those are found by email.
  const bookings = await forgetBookings(admin, email);
  if (!/^\d{1,20}$/.test(customerId)) return bookings;
  let count = bookings + await forgetCustomer(admin, customerId);
  for (const { type, remove, blank } of RECORDS) {
    for (const record of await theirRecords(admin, type, customerId)) {
      if (remove) await run(admin, DELETE, { id: record.id });
      else {
        // A store's older question records may not have an email field yet.
        const values = { ...blank };
        if (type === 'jci_question' && !record.fields.some((field) => field.key === 'email')) delete values.email;
        // Nobody is left to buy it, so an open offer is closed.
        if (type === 'jci_offer' && record.fields.some((field) => field.key === 'status' && field.value === 'pending')) values.status = 'declined';
        await run(admin, UPDATE, { id: record.id, metaobject: { fields: Object.entries(values).map(([key, value]) => ({ key, value })) } });
      }
      count += 1;
    }
  }
  return count;
}
