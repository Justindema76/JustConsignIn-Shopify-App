/* eslint-disable react/prop-types */
import { useRef, useState } from 'react';

// The picture on a store menu link: automatic, one the owner picks, or none.

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

function sized(url, size) {
  if (!url.startsWith('https://cdn.shopify.com/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}width=${size}&height=${size}&crop=center`;
}

// Menu pictures are small, so big photos are shrunk before they are sent.
async function shrink(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.88); });
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'menu-picture'}.jpg`, { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error) throw new Error(payload.error || 'That did not work. Try again.');
  return payload;
}

async function upload(file, title) {
  const form = new FormData();
  form.append('image', await shrink(file));
  form.append('alt', title || 'Menu picture');
  const saved = await readJson(await fetch('/api/consignment-image', { method: 'POST', body: form }));
  if (saved.url) return saved.url;
  for (let tries = 0; tries < 20; tries += 1) {
    await sleep(1000);
    const found = await readJson(await fetch(`/api/menu-pictures?file=${encodeURIComponent(saved.id)}`));
    if (found.url) return found.url;
    if (found.failed) break;
  }
  throw new Error('Shopify could not use that picture. Try another one.');
}

export function pictureLabel(link) {
  if (link.image && !link.autoImage) return 'Your picture';
  return link.noImage ? 'No picture' : 'Automatic';
}

export function MenuPictureButton({ link, open, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={`Picture for ${link.title || 'this link'}: ${pictureLabel(link)}. Change`}
      style={{ width: 52, height: 52, padding: 0, flex: '0 0 52px', borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: '#f1f1f1', color: '#4a4a4a', fontSize: 11, lineHeight: 1.2, border: open ? '2px solid #1a1a1a' : '1px solid #c9c9c9' }}
    >
      {link.image
        ? <img src={sized(link.image, 120)} alt="" width="52" height="52" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        : link.noImage ? 'None' : 'Auto'}
    </button>
  );
}

export function MenuPicturePanel({ link, onChange, onClose }) {
  const input = useRef(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [pictures, setPictures] = useState(null);
  const [next, setNext] = useState(null);
  const set = (image, noImage) => {
    const rest = { ...link };
    delete rest.image;
    delete rest.autoImage;
    delete rest.noImage;
    onChange({ ...rest, ...(image ? { image } : {}), ...(noImage ? { noImage: true } : {}) });
  };
  const run = async (label, work) => {
    setBusy(label);
    setError('');
    try { await work(); } catch (problem) { setError(problem.message); }
    setBusy('');
  };
  const load = (after) => run('Loading your pictures…', async () => {
    const page = await readJson(await fetch(`/api/menu-pictures${after ? `?after=${encodeURIComponent(after)}` : ''}`));
    setPictures((old) => [...(after ? old || [] : []), ...page.pictures]);
    setNext(page.next);
  });
  const send = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) run('Uploading…', async () => { set(await upload(file, link.title)); onClose(); });
  };
  return (
    <div style={{ flex: '1 1 100%', border: '1px solid #dcdcdc', borderRadius: 8, padding: 12, background: '#fff', display: 'grid', gap: 10 }}>
      <div>
        <strong>{link.title ? `Picture for ${link.title}` : 'Picture'}</strong>
        <span className="consignment-approval-meta" style={{ marginLeft: 8 }}>{pictureLabel(link)}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="consignment-btn primary" type="button" disabled={Boolean(busy)} onClick={() => input.current?.click()}>Upload a picture</button>
        <button className="consignment-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => load()}>Choose from your store</button>
        {((link.image && !link.autoImage) || link.noImage) && <button className="consignment-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => set()}>Use automatic</button>}
        {!link.noImage && <button className="consignment-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => set('', true)}>No picture</button>}
        <button className="consignment-btn secondary" type="button" onClick={onClose}>Close</button>
        <input ref={input} type="file" accept="image/*" hidden onChange={send} />
      </div>
      <p className="consignment-approval-meta" style={{ margin: 0 }}>Automatic uses a photo of one of your items in stock.</p>
      {busy && <p role="status" className="consignment-approval-meta" style={{ margin: 0 }}>{busy}</p>}
      {error && <p role="alert" className="consignment-approval-meta" style={{ margin: 0, color: '#991b1b' }}>{error}</p>}
      {pictures && !pictures.length && !busy && <p className="consignment-approval-meta" style={{ margin: 0 }}>Your store has no pictures yet. Upload one.</p>}
      {pictures?.length > 0 && (
        <div style={{ maxHeight: 300, overflowY: 'auto', display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, 76px)', gridAutoRows: 76 }}>
          {pictures.map((picture, index) => (
            <button
              key={picture.id}
              type="button"
              aria-label={picture.alt ? `Use ${picture.alt}` : `Use picture ${index + 1}`}
              onClick={() => { set(picture.url); onClose(); }}
              style={{ padding: 0, border: link.image === picture.url ? '3px solid #1a1a1a' : '1px solid #dcdcdc', borderRadius: 8, overflow: 'hidden', cursor: 'pointer', width: 76, height: 76, background: '#f1f1f1' }}
            >
              <img src={sized(picture.url, 160)} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            </button>
          ))}
        </div>
      )}
      {next && <div><button className="consignment-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => load(next)}>Show more</button></div>}
    </div>
  );
}
