/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import Header from '../../components/consignment/Header';
import ShopifyProductPanel from '../../components/consignment/ShopifyProductPanel';
import SocialPostPanel from '../../components/social/SocialPostPanel';
import MetaProductPostPanel from '../../components/social/MetaProductPostPanel';
import '../../components/consignment/photo-start.css';
import { money } from '../../components/consignment/PhotoParts';
import { addPhotosToListing } from '../../lib/photoCheck';
import { createShopifyProduct } from '../../consignmentApi';

const EMPTY_PRODUCT = {
  photo: null,
  photoId: null,
  media: [],
  productType: '',
  collections: [],
  shopifyTitle: '',
  shopifyPrice: '',
  tags: '',
  vendor: '',
  productDescription: '',
  shopifyCategoryId: '',
  shopifyCategoryName: '',
  sku: '',
  weight: '',
  weightUnit: 'KILOGRAMS',
  shopifyHandle: '',
  seoTitle: '',
  seoDescription: '',
  publishToPos: true,
  publishOnline: false,
  publishMeta: false,
};

export default function ShopifyProductScreen({
  onBack,
  onCreated,
  tier2Enabled = false,
  bought = null,
}) {
  // bought: something checked with "Worth buying?", with its listing ready.
  const [shopifyForm, setShopifyForm] = useState(() => (bought ? {
    ...EMPTY_PRODUCT,
    shopifyTitle: bought.answer.item.description,
    shopifyPrice: bought.answer.price?.middle ?? '',
    vendor: bought.answer.item.brand,
    productType: bought.answer.item.type,
    productDescription: bought.answer.text,
    tags: bought.answer.tags,
  } : EMPTY_PRODUCT));
  const [syncing, setSyncing] = useState(false);
  const [linkedProduct, setLinkedProduct] = useState(null);
  const [error, setError] = useState('');

  const photosSent = useRef(false);
  useEffect(() => {
    if (!bought || photosSent.current) return;
    photosSent.current = true;
    addPhotosToListing(bought.photos, bought.answer.item.description, setShopifyForm).catch((value) => setError(value.message));
  }, [bought]);
  const price = Number(shopifyForm.shopifyPrice) || 0;

  async function createProduct() {
    setSyncing(true);
    setError('');
    try {
      const product = await createShopifyProduct(shopifyForm);
      setLinkedProduct(product);
      onCreated?.(product);
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not create the Shopify product');
      throw value;
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <Header
        eyebrow="Direct to Shopify"
        title="Add Shopify Product"
        onBack={onBack}
      />

      <div className="consignment-body">
        <div className="consignment-form-shell">
          {error && (
            <div className="consignment-card" style={{ color: 'var(--danger)' }}>
              {error}
            </div>
          )}

          {bought && (
            <section className="photo-start bought-strip">
              <div className="photo-start-shot"><img src={bought.photos[0].url} alt="" /></div>
              <div>
                <h2>Your listing is filled in</h2>
                {bought.cost !== null && price > 0
                  ? <p>You paid <b>{money(bought.cost, bought.answer.currency)}</b>. At <b>{money(price, bought.answer.currency)}</b> you’d make about <b>{money(Math.max(0, Math.round(price - bought.cost)), bought.answer.currency)}</b>, before fees and shipping.</p>
                  : <p>{price > 0 ? 'Check it over, then create the product.' : 'Add a price and check it over, then create the product.'}</p>}
              </div>
            </section>
          )}
          <ShopifyProductPanel
            shopifyForm={shopifyForm}
            setShopifyForm={setShopifyForm}
            linkedProductId={linkedProduct?.id || ''}
            linkedStatus={linkedProduct?.status || ''}
            tier2Enabled={tier2Enabled}
            syncing={syncing}
            onSync={linkedProduct ? null : createProduct}
            direct
          />

          <SocialPostPanel
            item={{
              id: linkedProduct?.id || 'new-shopify-product',
              shopifyProductId: linkedProduct?.id || '',
              description: shopifyForm.shopifyTitle,
              shopifyTitle: shopifyForm.shopifyTitle,
              shopifyPrice: shopifyForm.shopifyPrice,
              vendor: shopifyForm.vendor,
              productDescription: shopifyForm.productDescription,
              tags: shopifyForm.tags,
              photo: shopifyForm.media?.[0]?.url || shopifyForm.photo,
              shopifyPhoto: shopifyForm.media?.[0]?.url || shopifyForm.photo,
              shopifyMedia: shopifyForm.media || [],
            }}
          />

          <MetaProductPostPanel
            item={{
              shopifyProductId: linkedProduct?.id || '',
              description: shopifyForm.shopifyTitle,
              shopifyTitle: shopifyForm.shopifyTitle,
              shopifyPrice: shopifyForm.shopifyPrice,
              vendor: shopifyForm.vendor,
              productDescription: shopifyForm.productDescription,
              tags: shopifyForm.tags,
              photo: shopifyForm.media?.[0]?.url || shopifyForm.photo,
              shopifyPhoto: shopifyForm.media?.[0]?.url || shopifyForm.photo,
              shopifyMedia: shopifyForm.media || [],
            }}
          />
        </div>
      </div>
    </>
  );
}
