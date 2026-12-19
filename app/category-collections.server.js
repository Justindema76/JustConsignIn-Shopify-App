// One store collection per item category (Clothing, Shoes, ...), so the
// store menu can follow the categories sellers and the store choose from.
// Every product is tagged with its category; the collection holds every
// product with that tag, whoever listed it.

const FIND_QUERY = `#graphql
  query CategoryCollection($identifier: CollectionIdentifierInput!) {
    collectionByIdentifier(identifier: $identifier) { id handle }
  }
`;

const CREATE_MUTATION = `#graphql
  mutation CreateCategoryCollection($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection { id handle }
      userErrors { field message }
    }
  }
`;

const PUBLISH_MUTATION = `#graphql
  mutation PublishCategoryCollection($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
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

export function categoryHandle(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function categoryTag(name) {
  return String(name || '').trim().slice(0, 60);
}

const ready = new Set();

// Makes sure the category's collection exists and is on the Online Store.
// Never stops an item from being listed: problems are logged.
export async function ensureCategoryCollection(admin, name, onlineStorePublicationId, shop) {
  const handle = categoryHandle(name);
  if (!handle) return null;
  const key = `${shop || 'shop'}:${handle}`;
  if (ready.has(key)) return handle;
  try {
    const found = await graphql(admin, FIND_QUERY, { identifier: { handle } });
    if (found.collectionByIdentifier?.id && onlineStorePublicationId) {
      // Made somewhere else (by hand or by the theme) and maybe never put
      // on the Online Store: publish it so its page works.
      const published = await graphql(admin, PUBLISH_MUTATION, {
        id: found.collectionByIdentifier.id,
        input: [{ publicationId: onlineStorePublicationId }],
      }).catch(() => null);
      const errors = published?.publishablePublish?.userErrors || [];
      if (errors.length) console.warn('Category collection publish', name, errors.map((error) => error.message).join(', '));
    }
    if (!found.collectionByIdentifier?.id) {
      const data = await graphql(admin, CREATE_MUTATION, {
        input: {
          title: categoryTag(name),
          handle,
          ruleSet: { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: categoryTag(name) }] },
        },
      });
      const errors = data.collectionCreate?.userErrors || [];
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
      if (onlineStorePublicationId) {
        await graphql(admin, PUBLISH_MUTATION, {
          id: data.collectionCreate.collection.id,
          input: [{ publicationId: onlineStorePublicationId }],
        });
      }
    }
    ready.add(key);
    return handle;
  } catch (error) {
    console.warn('Could not set up the category collection', name, error?.message);
    return null;
  }
}
