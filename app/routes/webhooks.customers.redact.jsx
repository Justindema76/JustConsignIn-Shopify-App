import { authenticate } from "../shopify.server";
import { forgetShopper } from "../forget-shopper.server";

// Mandatory Shopify compliance webhook — fires ~10 days after a shop's
// customer requests erasure (or automatically ~6 months after their last
// order), instructing the app to delete any personal data it holds about
// that specific customer.
//
// An in-store consignor's login is saved on their consignor record in the
// store, so it is disconnected here. The consignor record itself belongs to
// the store and is kept. Their offers, questions, appointments and watch list are cleared
// too (see forget-shopper.server.js).
export const action = async ({ request }) => {
  const { admin, shop, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`, {
    customerId: payload?.customer?.id,
  });

  if (admin) await forgetShopper(admin, payload?.customer?.id, payload?.customer?.email);

  return new Response();
};
