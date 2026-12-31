// Pictures the store owner can put on a menu link.

const FILES = `#graphql
  query MenuPictures($after: String) {
    files(first: 40, after: $after, reverse: true, sortKey: CREATED_AT, query: "media_type:IMAGE") {
      nodes { id alt ... on MediaImage { image { url } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const FILE = `#graphql
  query MenuPicture($id: ID!) {
    node(id: $id) { ... on MediaImage { fileStatus image { url } } }
  }
`;

async function graphql(admin, query, variables) {
  const payload = await admin.graphql(query, { variables }).then((response) => response.json());
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

export async function loadPictures(admin, after = null) {
  const { files } = await graphql(admin, FILES, { after });
  return {
    pictures: files.nodes.filter((node) => node.image?.url).map((node) => ({ id: node.id, url: node.image.url, alt: node.alt || '' })),
    next: files.pageInfo.hasNextPage ? files.pageInfo.endCursor : null,
  };
}

export async function pictureUrl(admin, id) {
  if (!/^gid:\/\/shopify\/MediaImage\/\d+$/.test(id)) return { url: null, failed: true };
  const { node } = await graphql(admin, FILE, { id });
  return { url: node?.image?.url || null, failed: !node || node.fileStatus === 'FAILED' };
}
