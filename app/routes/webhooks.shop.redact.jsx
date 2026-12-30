import { authenticate } from "../shopify.server";
import db from "../db.server";

// Mandatory Shopify compliance webhook — fires 48 hours after a shop
// uninstalls the app, as the final guaranteed instruction to delete any
// shop-related data the app still holds.
//
// The app's own database holds login sessions, the store's Buffer (social
// media) login, saved photo checks, and a monthly count of photo checks with
// what they cost and any extra ones bought (see prisma/schema.prisma). Consignors, items, offers
// and questions live in the store's own Shopify records, not here.
export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  await db.session.deleteMany({ where: { shop } });
  await db.bufferConnection.deleteMany({ where: { shop } });
  await db.bufferOAuthState.deleteMany({ where: { shop } });
  await db.savedCheck.deleteMany({ where: { shop } });
  await db.photoUsage.deleteMany({ where: { shop } });
  // The cost stays in the owner's totals, without the store's name on it.
  await db.photoCost.updateMany({ where: { shop }, data: { shop: 'Stores that left' } });
  await db.photoCredit.deleteMany({ where: { shop } });
  await db.photoPack.deleteMany({ where: { shop } });

  return new Response();
};
