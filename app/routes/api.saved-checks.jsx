import { authenticate } from '../shopify.server';
import { changeCheck, listChecks, removeCheck } from '../saved-checks.server';

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  return Response.json({ checks: await listChecks(session.shop) });
}

export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  const body = await request.json().catch(() => null);
  if (!body?.id) return Response.json({ error: 'Something went wrong. Try again.' }, { status: 400 });
  if (request.method === 'DELETE') {
    await removeCheck(session.shop, body.id);
    return Response.json({ ok: true });
  }
  if (request.method !== 'POST') return Response.json({ error: 'Unsupported operation' }, { status: 405 });
  const ok = await changeCheck(session.shop, body.id, body);
  return Response.json(ok ? { ok } : { error: 'That didn’t save. Try again.' }, { status: ok ? 200 : 400 });
}
