import { authenticate } from '../shopify.server';
import { OWNER_STORES } from '../lib/photoAnswer';
import { googleUsage } from '../google-photo-match.server';
import { costSummary } from '../photo-costs.server';

// Covers every store, so only the owner's own store can open it.
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  if (!OWNER_STORES.includes(session.shop)) return Response.json({ error: 'Not found' }, { status: 404 });
  const [costs, google] = await Promise.all([costSummary(), googleUsage()]);
  return Response.json({ ...costs, google });
}
