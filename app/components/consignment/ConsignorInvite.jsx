/* eslint-disable react/prop-types */
import { useState } from 'react';
import { createConsignorInvite, disconnectConsignor } from '../../consignmentApi';
import { qrSvg } from '../../lib/qr.js';

function longDate(value) {
  return new Date(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

// Gives an in-store consignor their own page on the store's website, through
// a private link that works once.
export default function ConsignorInvite({ consignor, storeName, allowed, onChanged }) {
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const name = consignor.firstName || 'this consignor';

  async function run(work) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  const makeLink = () => run(async () => {
    setCopied(false);
    setLink(await createConsignorInvite(consignor.id));
  });

  const copyLink = () => run(async () => {
    try {
      await navigator.clipboard.writeText(link.url);
    } catch {
      throw new Error('Could not copy. Select the link and copy it yourself.');
    }
    setCopied(true);
  });

  const disconnect = () => run(async () => {
    await disconnectConsignor(consignor.id);
    setConfirming(false);
    await onChanged?.();
  });

  const message = link ? `Hi ${consignor.firstName || 'there'}, see your items at ${storeName || 'our store'}, what has sold and what you are owed. This link is just for you: ${link.url}` : '';
  const code = link && showCode ? qrSvg(link.url) : null;

  return (
    <section className="consignment-card consignment-invite" aria-label="Consignor dashboard access">
      {!allowed && (
        <>
          <h3>Give {name} their own dashboard</h3>
          <p>Consignors can see their items, sales and payouts on your website. This comes with the Growth plan.</p>
        </>
      )}

      {allowed && consignor.portalCustomerId && (
        <>
          <h3>{name} has a dashboard</h3>
          <p>They sign in on your website to see their items, what has sold and what they are owed.</p>
          {!confirming && <button type="button" className="consignment-btn secondary" onClick={() => setConfirming(true)}>Disconnect</button>}
          {confirming && (
            <div className="consignment-invite-actions">
              <span>{name} will need a new link to get back in.</span>
              <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="consignment-btn danger" disabled={busy} onClick={disconnect}>Disconnect</button>
            </div>
          )}
        </>
      )}

      {allowed && !consignor.portalCustomerId && (
        <>
          <h3>Invite {name}</h3>
          <p>They get their own page on your website with their items, what has sold and what they are owed. They can look, but not change anything.</p>
          {!link && <button type="button" className="consignment-btn" disabled={busy} onClick={makeLink}>{busy ? 'Making the link...' : 'Make a private link'}</button>}
          {link && (
            <>
              <div className="consignment-invite-link">
                <input className="consignment-input" readOnly value={link.url} aria-label="Private link" onFocus={(event) => event.target.select()} />
                <button type="button" className="consignment-btn" disabled={busy} onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
              </div>
              <div className="consignment-invite-actions">
                <a className="consignment-btn secondary" href={`sms:${String(consignor.phone || '').replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(message)}`}>Text it</a>
                <a className="consignment-btn secondary" href={`mailto:${consignor.email || ''}?subject=${encodeURIComponent(`Your items at ${storeName || 'our store'}`)}&body=${encodeURIComponent(message)}`}>Email it</a>
                <button type="button" className="consignment-btn secondary" onClick={() => setShowCode(!showCode)}>{showCode ? 'Hide QR code' : 'Show QR code'}</button>
              </div>
              {code && (
                <svg className="consignment-invite-code" viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label="QR code for the private link" shapeRendering="crispEdges">
                  <rect width={code.size} height={code.size} fill="#fff" />
                  <path d={code.path} fill="#14162b" />
                </svg>
              )}
              <p>It works once, until {longDate(link.expiresAt)}. Making a new link turns this one off.</p>
            </>
          )}
        </>
      )}
      {error && <p className="consignment-invite-error" role="alert">{error}</p>}
    </section>
  );
}
