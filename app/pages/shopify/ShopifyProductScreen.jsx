/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import Header from '../../components/consignment/Header';
import PhotoStart from '../../components/consignment/PhotoStart';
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

const fromAnswer = (answer) => ({
  shopifyTitle: answer.item.description,
  shopifyPrice: answer.price?.middle ?? '',
  vendor: answer.item.brand,
  productType: answer.item.type,
  productDescription: answer.text,
  tags: answer.tags,
});

export default function ShopifyProductScreen({
  onBack,
  onCreated,
  tier2Enabled = false,
  bought = null,
  items = [],
  photoUsage = null,
  onPhotoUsed,
}) {
  // bought: something checked with "Worth buying?", with its listing ready.
  const [shopifyForm, setShopifyForm] = useState(() => (bought ? { ...EMPTY_PRODUCT, ...fromAnswer(bought.answer) } : EMPTY_PRODUCT));
  const [syncing, setSyncing] = useState(false);
  const [linkedProduct, setLinkedProduct] = useState(null);
  const [error, setError] = useState('');
  const [filled, setFilled] = useState(false);
  const [asked, setAsked] = useState(null);

  const photosSent = useRef(false);
  useEffect(() => {
    if (!bought || photosSent.current) return;
    photosSent.current = true;
    addPhotosToListing(bought.photos, bought.answer.item.description, setShopifyForm).catch((value) => setError(value.message));
  }, [bought]);
  const price = Number(shopifyForm.shopifyPrice) || 0;

  const addPhotos = (photos, title) => {
    setError('');
    addPhotosToListing(photos, title, setShopifyForm).catch((value) => setError(value.message));
  };

  function fillFromPhoto(answer, photos) {
    setFilled(true);
    setShopifyForm((current) => ({
      ...current,
      ...fromAnswer(answer),
      ...(answer.noPrice && { shopifyPrice: current.shopifyPrice }),
      media: (current.media || []).filter((entry) => !photos.some((photo) => photo.url === entry.clientKey)),
    }));
    addPhotos(photos, answer.item.description);
  }

  function clearPhoto() {
    setFilled(false);
    setError('');
    setShopifyForm(EMPTY_PRODUCT);
  }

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

          {photoUsage && !bought && !linkedProduct && (
            <PhotoStart
              usage={photoUsage}
              onUsed={onPhotoUsed}
              items={items}
              price={shopifyForm.shopifyPrice}
              onFill={fillFromPhoto}
              onKeep={(photos) => addPhotos(photos, shopifyForm.shopifyTitle || 'Item photo')}
              onPrice={(amount) => setShopifyForm((current) => ({ ...current, shopifyPrice: amount }))}
              onClear={clearPhoto}
              asked={asked}
            />
          )}

          {bought && (
            <section className="photo-start bought-strip">
              {bought.photos[0] && <div className="photo-start-shot"><img src={bought.photos[0].url} alt="" /></div>}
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
            onReadPhotos={photoUsage && !bought && !filled ? setAsked : null}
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
