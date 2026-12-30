import { authenticate } from "../shopify.server";

// Mandatory Shopify compliance webhook — fires when a shop's customer
// requests a copy of their data. Shopify requires every public app to
// register this topic.
//
// The app's own database holds nothing about shoppers. What the app saves
// about one (offers, questions, watch list, a consignor's login) is kept in
// the store's own Shopify records, where the store can already see it all
// and hand over a copy. So there is nothing separate to send from here.
export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`, {
    customerId: payload?.customer?.id,
    ordersRequested: payload?.orders_requested,
  });

  return new Response();
};
