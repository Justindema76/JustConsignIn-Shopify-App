// "Ask the seller", at https://<store>/apps/sell/question.
//
// GET  ?productId=123&format=json   { signedIn, isOwnItem, questions } answered questions
//                                   shown on that item page (public, no names)
// GET  ?mine=1&format=json          the signed-in shopper's own questions
// POST { productId, question, name } asks the seller a question
//
// Messages stay in the store: no emails or phone numbers are shared.

import { authenticate } from '../shopify.server';
import { QuestionError, askQuestion, isOwnItem, myQuestions, publicQuestions } from '../questions.server';

const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(error) {
  if (error instanceof QuestionError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error('Question error', error);
  return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: NO_STORE });
}

export async function loader({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  const url = new URL(request.url);
  const customerId = url.searchParams.get('logged_in_customer_id') || '';
  try {
    if (url.searchParams.get('mine') === '1') {
      if (!customerId) return Response.json({ signedIn: false, questions: [] }, { headers: NO_STORE });
      return Response.json({ signedIn: true, questions: await myQuestions(admin, customerId, session?.shop) }, { headers: NO_STORE });
    }
    const productId = url.searchParams.get('productId');
    const [questions, own] = await Promise.all([
      publicQuestions(admin, productId, session?.shop),
      isOwnItem(admin, customerId, productId).catch(() => false),
    ]);
    return Response.json({ signedIn: Boolean(customerId), isOwnItem: own, questions }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) return Response.json({ error: 'Not available.' }, { status: 503, headers: NO_STORE });
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';
  try {
    const body = await request.json().catch(() => ({}));
    const { willEmail } = await askQuestion(admin, customerId, body, session?.shop);
    return Response.json({
      ok: true,
      message: willEmail
        ? "Question sent. We'll email you the answer. It will also be on your watch list page."
        : 'Question sent. You will see the answer on your watch list page.',
    }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
