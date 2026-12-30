import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }
  // The store's social media login is not needed once the app is gone.
  await db.bufferConnection.deleteMany({ where: { shop } });
  await db.bufferOAuthState.deleteMany({ where: { shop } });

  return new Response();
};
