import { unauthenticated } from '../shopify.server';
import { sellerShippingRates, verifyShopifyHmac } from '../seller-shipping.server';

// Shopify asks here for the shipping price of seller items at checkout.
// Answers fast and never fails the checkout: on any problem it returns no
// rates, and Shopify shows the store's other options.
export const action = async ({ request }) => {
  const raw = await request.text();
  const shop = String(request.headers.get('x-shopify-shop-domain') || '').toLowerCase();
  const hmac = request.headers.get('x-shopify-hmac-sha256');
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return Response.json({ rates: [] }, { status: 400 });
  if (hmac && !verifyShopifyHmac(raw, hmac, process.env.SHOPIFY_API_SECRET)) return Response.json({ rates: [] }, { status: 401 });
  try {
    const body = JSON.parse(raw);
    const { admin } = await unauthenticated.admin(shop);
    const rates = await sellerShippingRates(admin, shop, body.rate);
    return Response.json({ rates });
  } catch (error) {
    console.error('Seller shipping rates failed', shop, error?.message);
    return Response.json({ rates: [] });
  }
};

export const loader = () => new Response('Not found', { status: 404 });
