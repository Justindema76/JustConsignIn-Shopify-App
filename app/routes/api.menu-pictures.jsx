import { authenticate } from '../shopify.server';
import { pageLock } from '../plan-gate.server';
import { loadPictures, pictureUrl } from '../menu-pictures.server';

// Pictures for the store menu: the ones already in the store's Files, and
// the address of one that was just uploaded (Shopify needs a moment).
export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  if (await pageLock(admin, session.shop, 'storeMenu')) return Response.json({ error: 'The store menu is not part of your plan.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  try {
    if (params.get('file')) return Response.json(await pictureUrl(admin, params.get('file')));
    return Response.json(await loadPictures(admin, params.get('after') || null));
  } catch (error) {
    console.error('Menu pictures', error);
    return Response.json({ error: 'Your pictures could not be loaded. Try again.' }, { status: 500 });
  }
};
