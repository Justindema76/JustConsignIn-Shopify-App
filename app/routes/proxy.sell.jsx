// "Sell with us" page on the merchant's storefront.
//
// Shopify forwards https://<store>/apps/sell to /proxy/sell here (an app
// proxy, set up in shopify.app.toml) and signs each request. The page is
// returned as Liquid so it shows inside the store's own theme, header and
// footer. Its data and actions go through this same address.

import { onStoreTime } from '../store-day.server';
import { authenticate } from '../shopify.server';
import {
  SellerError,
  applyToSell,
  editItem,
  getEditItem,
  getSellerState,
  shipItem,
  submitItem,
  updateProfile,
  withdrawItem,
  setItemOffers,
} from '../seller-portal.server';
import { dashboardPage } from '../dashboard-page.server';
import { OfferError, decideOffer, sellerOffers } from '../offers.server';
import { QuestionError, answerQuestion, sellerQuestions } from '../questions.server';

const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(error) {
  if (error instanceof SellerError || error instanceof OfferError || error instanceof QuestionError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error('Seller page error', error);
  return Response.json(
    { error: 'Something went wrong. Please try again.' },
    { status: 500, headers: NO_STORE },
  );
}

export async function loader({ request }) {
  const { admin, liquid, session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);

  if (url.searchParams.get('format') !== 'json') {
    return liquid(await dashboardPage(admin, session?.shop, url.searchParams), { layout: true, headers: NO_STORE });
  }
  if (!admin) {
    return Response.json(
      { error: 'This store is not set up for sellers yet.' },
      { status: 503, headers: NO_STORE },
    );
  }
  try {
    const customerId = url.searchParams.get('logged_in_customer_id') || '';
    if (url.searchParams.get('edit')) {
      const item = await getEditItem(admin, customerId, url.searchParams.get('edit'));
      return Response.json({ item }, { headers: NO_STORE });
    }
    const state = await onStoreTime(admin, session?.shop, () => getSellerState(admin, customerId));
    if (state.seller?.status === 'approved') {
      state.offers = await sellerOffers(admin, customerId, session?.shop).catch((error) => {
        console.warn('Could not load offers', error?.message);
        return [];
      });
      state.questions = await sellerQuestions(admin, customerId, session?.shop).catch((error) => {
        console.warn('Could not load questions', error?.message);
        return [];
      });
    }
    return Response.json(state, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function action({ request }) {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin) {
    return Response.json(
      { error: 'This store is not set up for sellers yet.' },
      { status: 503, headers: NO_STORE },
    );
  }
  const customerId = new URL(request.url).searchParams.get('logged_in_customer_id') || '';

  try {
    const type = request.headers.get('content-type') || '';
    if (type.includes('multipart/form-data')) {
      const form = await request.formData();
      if (form.get('operation') === 'profile') {
        await updateProfile(admin, customerId, form);
        return Response.json({ ok: true, message: 'Profile saved. Your shop page is updated.' }, { headers: NO_STORE });
      }
      if (form.get('operation') === 'edit') {
        const stage = await editItem(admin, session, customerId, form, session?.shop);
        const message = stage === 'live'
          ? 'Saved. Your changes are on the store now.'
          : stage === 'declined' ? 'Saved and sent for approval again.' : 'Saved. It is still waiting for approval.';
        return Response.json({ ok: true, message }, { headers: NO_STORE });
      }
      await submitItem(admin, customerId, form);
      return Response.json({ ok: true, message: 'Sent for approval.' }, { headers: NO_STORE });
    }

    const body = await request.json().catch(() => ({}));
    if (body.operation === 'apply') {
      await onStoreTime(admin, session?.shop, () => applyToSell(admin, customerId, body));
      return Response.json({ ok: true, message: 'Thanks! The store will review your application.' }, { headers: NO_STORE });
    }
    if (body.operation === 'ship') {
      await onStoreTime(admin, session?.shop, () => shipItem(admin, customerId, body));
      return Response.json({ ok: true, message: 'Marked as shipped. The buyer was emailed the tracking.' }, { headers: NO_STORE });
    }
    if (body.operation === 'offer-accept' || body.operation === 'offer-decline') {
      const accept = body.operation === 'offer-accept';
      const result = await decideOffer(admin, { offerId: body.offerId, accept, by: 'seller', customerId }, session?.shop);
      const message = !accept
        ? 'Offer declined.'
        : result.emailed
          ? 'Offer accepted. The buyer was emailed a checkout link, and the item is held for them for 48 hours.'
          : 'Offer accepted. The item is held for the buyer for 48 hours.';
      return Response.json({ ok: true, message }, { headers: NO_STORE });
    }
    if (body.operation === 'question-answer') {
      const result = await answerQuestion(admin, {
        questionId: body.questionId, answer: body.answer, showPublic: body.showPublic === true, by: 'seller', customerId,
      }, session?.shop);
      return Response.json({
        ok: true,
        message: result.isPublic ? 'Answer sent, and shown on the item page.' : 'Answer sent to the buyer.',
      }, { headers: NO_STORE });
    }
    if (body.operation === 'offers-setting') {
      const on = await setItemOffers(admin, customerId, body, session?.shop);
      return Response.json({ ok: true, message: on ? 'Shoppers can now make offers on this item.' : 'Offers are off for this item.' }, { headers: NO_STORE });
    }
    if (body.operation === 'withdraw') {
      await withdrawItem(admin, customerId, String(body.itemId || ''));
      return Response.json({ ok: true, message: 'Item removed.' }, { headers: NO_STORE });
    }
    return Response.json({ error: 'Unknown request.' }, { status: 400, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
