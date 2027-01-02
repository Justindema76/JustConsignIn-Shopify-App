import { authenticate } from "../shopify.server";
import { recordSoldItem, saleSource } from "../order-sales.server";
import { takeSoldOutOfMenu } from "../product-types.server";

export const action = async ({ request }) => {
  const { admin, payload, shop, topic } = await authenticate.webhook(request);

  if (!admin) {
    console.error(`No Admin API session available for ${topic} webhook on ${shop}`);
    return new Response("Missing Admin API session", { status: 500 });
  }

  const lineItems = Array.isArray(payload.line_items) ? payload.line_items : [];
  const results = [];

  for (const lineItem of lineItems) {
    results.push(await recordSoldItem(admin, payload, lineItem));
  }

  await takeSoldOutOfMenu(admin, shop, lineItems.map((lineItem) => lineItem.product_id));

  console.log(`Processed ${topic} webhook for ${shop}`, {
    order: payload.name || payload.id,
    source: saleSource(payload),
    results,
  });

  return new Response();
};
