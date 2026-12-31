// Reads every record, not only the first page. Shopify hands over at most
// 250 at a time, so a store with more needs several requests. A store that
// fits on one page still makes only one.

const MAX_TRIES = 8;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const errorList = (payload) => {
  const errors = payload?.errors;
  if (!errors) return [];
  if (Array.isArray(errors)) return errors;
  return errors.graphQLErrors?.length ? errors.graphQLErrors : [errors];
};

const isThrottled = (errors) => errors.some((error) => error?.extensions?.code === 'THROTTLED'
  || /^throttled$/i.test(String(error?.message || '').trim()));

// How long until Shopify has room for the request it just refused.
export function throttleWait(cost, attempt) {
  const status = cost?.throttleStatus;
  const short = Number(cost?.requestedQueryCost) - Number(status?.currentlyAvailable);
  const seconds = short > 0 && Number(status?.restoreRate) > 0 ? short / Number(status.restoreRate) : attempt;
  return Math.min(10, Math.max(0.5, seconds)) * 1000;
}

// One request to Shopify. When Shopify says to slow down, the request was not
// carried out, so waiting and asking again is safe for changes as well.
export async function askShopify(admin, query, variables = {}, { wait = sleep } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let payload;
    let thrown = null;
    try {
      const response = await admin.graphql(query, { variables });
      payload = await response.json();
    } catch (error) {
      // The Shopify library throws GraphQL errors, with the reply on `body`.
      thrown = error;
      payload = error?.body;
    }
    const errors = errorList(payload);
    if (!thrown && !errors.length) return payload.data;
    if (attempt >= MAX_TRIES || !isThrottled(thrown ? [...errors, thrown] : errors)) {
      throw thrown || new Error(errors.map((error) => error.message).join(', '));
    }
    await wait(throttleWait(payload?.extensions?.cost, attempt));
  }
}

// Every record of one kind. `query` takes $after and returns `metaobjects`
// with pageInfo. Pass `first` when page one is already loaded. Fails rather
// than returning part of the list: missing records mean missing money.
export async function everyRecord(admin, query, { variables = {}, first = null } = {}) {
  const found = new Map();
  const seen = new Set();
  let page = first || (await askShopify(admin, query, { ...variables, after: null })).metaobjects;
  for (;;) {
    // A record that moves while the pages load can show up twice.
    for (const node of page?.nodes || []) {
      const key = node.id || node.handle;
      if (!found.has(key)) found.set(key, node);
    }
    if (!page?.pageInfo?.hasNextPage) return [...found.values()];
    const after = page.pageInfo.endCursor;
    if (!after || seen.has(after)) throw new Error('Shopify did not return all of the records. Please try again.');
    seen.add(after);
    page = (await askShopify(admin, query, { ...variables, after })).metaobjects;
  }
}

const LINKED_QUERY = `#graphql
  query LinkedRecords($type: String!, $after: String) {
    metaobjects(type: $type, first: 250, after: $after) {
      nodes { id field(key: "consignor") { value } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// The ids of every record of one kind that belongs to a consignor.
export async function consignorRecordIds(admin, type, consignorId) {
  const nodes = await everyRecord(admin, LINKED_QUERY, { variables: { type } });
  return nodes.filter((node) => node.field?.value === consignorId).map((node) => node.id);
}
