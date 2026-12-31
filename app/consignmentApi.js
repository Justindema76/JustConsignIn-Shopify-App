const API_URL = '/api/consignment';
const IMAGE_API_URL = '/api/consignment-image';

async function request(method = 'GET', body) {
  const response = await fetch(API_URL, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Shopify request failed (${response.status})`);
  }

  return payload;
}

export function getConsignmentData() {
  return request();
}

export async function searchShopifyCategories(search) {
  const response = await fetch(`${API_URL}?taxonomy=${encodeURIComponent(search.trim())}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Could not search Shopify categories (${response.status})`);
  }
  return payload.categories || [];
}

export async function searchShopifyProducts(search) {
  const query = search ? `&productsQuery=${encodeURIComponent(search.trim())}` : '';
  const response = await fetch(`${API_URL}?products=1${query}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Could not load Shopify products (${response.status})`);
  }
  return payload.products || [];
}

export async function searchShopifyFiles(search) {
  const query = search ? `&filesQuery=${encodeURIComponent(search.trim())}` : '';
  const response = await fetch(`${API_URL}?files=1${query}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Could not load Shopify files (${response.status})`);
  }
  return payload.files || [];
}


export async function getShopifyPublishingChannels() {
  const response = await fetch(`${API_URL}?publishing=1`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Could not load Shopify publishing channels (${response.status})`);
  }
  return payload;
}

export async function getShopifyProductOrganization() {
  const response = await fetch(`${API_URL}?organization=1`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      payload.error || `Could not load Shopify product organization (${response.status})`,
    );
  }
  return {
    collections: payload.collections || [],
    tags: payload.tags || [],
  };
}

// The product types the store's Shopify products already have. Asked once
// and shared, then again after a minute so a new type shows up.
let storeTypes = null;
// The brands (vendors) saved in Shopify, asked for at most once a minute.
let storeBrandList = null;
export function getStoreBrands() {
  if (!storeBrandList || Date.now() - storeBrandList.at > 60000) {
    const answer = fetch(`${API_URL}?brands=1`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('Could not load brands'))))
      .then((payload) => payload.brands || []);
    answer.catch(() => { storeBrandList = null; });
    storeBrandList = { at: Date.now(), answer };
  }
  return storeBrandList.answer;
}

export function getStoreProductTypes() {
  if (!storeTypes || Date.now() - storeTypes.at > 60000) {
    const answer = fetch(`${API_URL}?types=1`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('Could not load product types'))))
      .then((payload) => payload.types || []);
    answer.catch(() => { storeTypes = null; });
    storeTypes = { at: Date.now(), answer };
  }
  return storeTypes.answer;
}

export function createConsignor(consignor) {
  return request('POST', { operation: 'createConsignor', consignor });
}

export function updateConsignor(consignorId, consignor) {
  return request('PATCH', { operation: 'updateConsignor', consignorId, consignor });
}

// { url, expiresAt } for a new private link; any older link stops working.
export function createConsignorInvite(consignorId) {
  return request('POST', { operation: 'inviteConsignor', consignorId });
}

export function disconnectConsignor(consignorId) {
  return request('POST', { operation: 'disconnectConsignor', consignorId });
}

// The pay list and paying from it.
export const getPayList = () => request('POST', { operation: 'payList' });
export const setPayoutCheck = (itemId, change) => request('POST', { operation: 'setPayoutCheck', itemId, ...change });
export const setPayoutEmail = (consignorId, email) => request('POST', { operation: 'setPayoutEmail', consignorId, email });
export const setShipDays = (consignorId, days) => request('POST', { operation: 'setShipDays', consignorId, days });
export const payMany = (payout) => request('POST', { operation: 'payMany', ...payout });
export const refreshPaypal = (payoutDate) => request('POST', { operation: 'refreshPaypal', payoutDate });
export const clearPaypalPayment = (paymentId) => request('POST', { operation: 'clearPaypal', paymentId });

export function deleteConsignor(consignorId, withItems = false) {
  return request('DELETE', { operation: 'deleteConsignor', consignorId, withItems });
}

function dataUrlToImageBlob(dataUrl) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl || '');
  if (!match) {
    throw new Error('The selected photo could not be prepared. Please take the photo again.');
  }

  const mimeType = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

async function uploadImage(dataUrl, alt) {
  if (!dataUrl?.startsWith('data:image/')) return null;

  const imageBlob = dataUrlToImageBlob(dataUrl);
  const formData = new FormData();
  const extension = imageBlob.type === 'image/png' ? 'png' : 'jpg';
  formData.append('image', imageBlob, `consignment-${Date.now()}.${extension}`);
  formData.append('alt', alt || 'Consignment item');

  const response = await fetch(IMAGE_API_URL, {
    method: 'POST',
    body: formData,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Image upload failed (${response.status})`);
  }
  return payload;
}

async function prepareItemPhoto(item) {
  const uploaded = await uploadImage(item.photo, item.description);
  if (!uploaded) return item;
  return {
    ...item,
    photoId: uploaded.id,
    photo: uploaded.url || item.photo,
  };
}


export function createConsignmentItems(consignorId, items) {
  const manualItems = items.map((item) => ({
    category: item.category,
    type: '',
    description: item.description,
    size: item.size,
    condition: item.condition,
    price: item.price,
    brand: item.brand,
    notes: item.notes,
    consignmentTerm: item.consignmentTerm,
    itemType: item.itemType,
    department: item.department,
    ageGroup: item.ageGroup,
  }));
  return request('POST', { operation: 'createItems', consignorId, items: manualItems });
}

export function updateConsignmentItem(itemId, item) {
  return request('PATCH', {
    operation: 'updateItem',
    itemId,
    item: {
      itemNumber: item.itemNumber,
      category: item.category,
      type: '',
      description: item.description,
      size: item.size,
      condition: item.condition,
      price: item.price,
      brand: item.brand,
      notes: item.notes,
      consignmentTerm: item.consignmentTerm,
      itemType: item.itemType,
      department: item.department,
      ageGroup: item.ageGroup,
    },
  });
}

export function deleteConsignmentItem(itemId) {
  return request('DELETE', { operation: 'deleteItem', itemId });
}

export async function createShopifyProduct(product) {
  const preparedProduct = await prepareItemPhoto(product);
  return request('POST', { operation: 'createShopifyProduct', product: preparedProduct });
}

export async function syncShopifyProduct(itemId, product) {
  const preparedProduct = await prepareItemPhoto(product);
  return request('POST', { operation: 'syncProduct', itemId, product: preparedProduct });
}

export function updateConsignmentItemStatus(itemId, status, details = {}) {
  return request('POST', { operation: 'updateItemStatus', itemId, status, ...details });
}

export function recordConsignorPayout(payout) {
  return request('POST', { operation: 'recordPayout', ...payout });
}

export function importConsignmentData(kind, rows) {
  return request('POST', { operation: 'importData', kind, rows });
}

// Sellers who post their own items on the store ("Sell with us").
export function setSellerStatus(consignorId, status) {
  return request('POST', { operation: 'setSellerStatus', consignorId, status });
}

export function approveSellerItem(itemId, item) {
  return request('POST', { operation: 'approveSubmission', itemId, item });
}

export function declineSellerItem(itemId, reason) {
  return request('POST', { operation: 'declineSubmission', itemId, reason });
}
