// Browser side of photo reading: shrink the pictures, send them, and put the
// same pictures into Shopify for the listing.
import { uploadImage } from '../components/consignment/productMedia.client';

export async function photoCheckStatus() {
  try {
    const response = await fetch('/api/photo-check');
    return response.ok ? await response.json() : { on: false };
  } catch {
    return { on: false };
  }
}

async function ask(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error('No connection. Check your signal and try again.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error || 'Something went wrong. Try again.'), { answered: Boolean(payload.error) });
  return payload;
}
// Checks saved for later.
const saved = (method, body) => ask('/api/saved-checks', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const savedChecks = async () => (await ask('/api/saved-checks')).checks;
export const changeSavedCheck = (id, change) => saved('POST', { id, ...change });
export const removeSavedCheck = (id) => saved('DELETE', { id });

export const photoCosts = () => ask('/api/photo-costs');
export const photoPacks = () => ask('/api/photo-packs');
// The same id is sent again on a retry, so pressing twice can't charge twice.
export const buyPhotoPack = (id, credits) => ask('/api/photo-packs', { method: 'POST', body: new URLSearchParams({ id, credits }) });

function openImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('That photo can’t be opened. Try a JPG or PNG.'));
    image.src = url;
  });
}

async function shrink(image, longest) {
  const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('That photo can’t be opened. Try a JPG or PNG.');
  return blob;
}

// A photo that's already in the listing, fetched back so it can be read.
async function fromListing(entry) {
  const url = new URL(entry.url, window.location.href);
  if (url.hostname === 'cdn.shopify.com') url.searchParams.set('width', '2000');
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) throw new Error('That photo can’t be opened. Try again, or take a new one.');
  return response.blob();
}

// { url } shows it, small goes to be read, large goes to Shopify. Takes a file,
// or a photo from the listing, which is marked so it isn't added twice.
export async function openPhoto(source) {
  const inListing = !(source instanceof Blob);
  const file = inListing ? await fromListing(source) : source;
  const url = URL.createObjectURL(file);
  try {
    const image = await openImage(url);
    const [small, large] = await Promise.all([shrink(image, 1500), shrink(image, 2400)]);
    return { url, inListing, small, ...(inListing && source.id && { saved: Promise.resolve({ id: source.id, url: source.url }) }), large: new File([large], 'item-photo.jpg', { type: 'image/jpeg' }) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

// A photo from a saved check only gets fetched when it has to be read again.
export async function readyToRead(photo) {
  if (photo.small) return;
  const url = URL.createObjectURL(await fromListing(photo));
  try {
    photo.small = await shrink(await openImage(url), 1500);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The photo's copy in Shopify. Saved once, however many places need it.
export async function savedPhoto(photo, title) {
  photo.saved ||= uploadImage(photo.large, title);
  try {
    return await photo.saved;
  } catch (error) {
    photo.saved = null;
    throw error;
  }
}

// details: what they know that a photo can't show.
// saved: the saved check this replaces.
// state: used, new, or priced when the store already has a price for it.
// reader: the owner can ask for a cheaper model.
export async function checkPhotos(photos, { state = 'used', reader = '', details = '', saved: id = '' } = {}) {
  const body = new FormData();
  body.append('state', state);
  if (reader) body.append('reader', reader);
  if (details.trim()) body.append('details', details.trim());
  if (id) body.append('saved', id);
  photos.forEach((photo) => body.append('photo', photo.small, 'photo.jpg'));
  let response;
  try {
    response = await fetch('/api/photo-check', { method: 'POST', body });
  } catch {
    throw new Error('No connection. Check your signal and try again.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.answer) throw new Error(payload.error || 'Something went wrong reading the photo. Try again.');
  return payload;
}

// Shows the photos in the listing straight away, then swaps each one for its
// Shopify copy. A photo that can't be saved is taken out and reported.
export async function addPhotosToListing(chosen, title, setForm) {
  const photos = chosen.filter((photo) => !photo.inListing);
  const setMedia = (change) => setForm((current) => {
    const media = change(current.media || []);
    return { ...current, media, photo: media[0]?.url || null, photoId: media[0]?.id || null };
  });
  setMedia((media) => [...media, ...photos.map(({ url }) => ({ id: null, url, clientKey: url, alt: title, pending: true }))]);
  const results = await Promise.all(photos.map(async (photo) => {
    const { url } = photo;
    try {
      const copy = await savedPhoto(photo, title);
      setMedia((media) => media.map((entry) => (entry.clientKey === url ? { alt: title, ...copy, clientKey: url } : entry)));
      return true;
    } catch {
      setMedia((media) => media.filter((entry) => entry.clientKey !== url));
      return false;
    }
  }));
  if (results.includes(false)) throw new Error('A photo didn’t save to Shopify. Add it again under Media.');
}
