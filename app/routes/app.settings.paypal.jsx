/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control */
import { useState } from 'react';
import { Form, useActionData, useLoaderData, useNavigation } from 'react-router';
import { authenticate } from '../shopify.server';
import { PaypalError, connectPaypal, disconnectPaypal, paypalStatus } from '../paypal.server';
import '../styles/consignment-global.css';
import '../styles/consignment-forms.css';

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  return { paypal: await paypalStatus(admin) };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  try {
    if (form.get('intent') === 'disconnect') {
      await disconnectPaypal(admin);
      return { ok: true, message: 'PayPal is disconnected.' };
    }
    await connectPaypal(admin, { mode: form.get('mode'), clientId: form.get('clientId'), secret: form.get('secret') });
    return { ok: true, message: 'PayPal is connected.' };
  } catch (error) {
    if (!(error instanceof PaypalError)) console.error('PayPal settings error', error?.message);
    return { ok: false, message: error instanceof PaypalError ? error.message : 'Something went wrong. Please try again.' };
  }
};

export default function PaypalSettings() {
  const { paypal } = useLoaderData();
  const result = useActionData();
  const busy = useNavigation().state !== 'idle';
  const [mode, setMode] = useState('test');
  const [confirming, setConfirming] = useState(false);
  const site = mode === 'live' ? 'Live' : 'Sandbox';

  return (
    <section className="consignment-card">
      <h2>PayPal payouts</h2>
      <p>Pay your consignors and online sellers from your own PayPal account, all at once from the pay list.</p>
      {result?.message && <p role="status"><b style={{ color: result.ok ? '#137a4a' : '#a5123f' }}>{result.message}</b></p>}

      {paypal.connected ? (
        <Form method="post" onSubmit={() => setConfirming(false)}>
          <p>
            <b>{paypal.mode === 'live' ? 'Connected. Payouts send real money.' : 'Connected for testing. No real money moves.'}</b><br />
            Client ID ending in {paypal.clientIdEnd}
          </p>
          <input type="hidden" name="intent" value="disconnect" />
          {!confirming && <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setConfirming(true)}>Disconnect</button>}
          {confirming && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>You will need the Client ID and Secret to connect again.</span>
              <button type="button" className="consignment-btn secondary" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="submit" className="consignment-btn danger" disabled={busy}>Disconnect</button>
            </div>
          )}
        </Form>
      ) : (
        <>
          <h3>What you need</h3>
          <ol>
            <li>A PayPal Business account, with your bank and email confirmed.</li>
            <li>PayPal&apos;s OK to use Payouts. Ask for it in PayPal. They email you the answer.</li>
            <li>Enough money in your PayPal balance to cover payouts and PayPal&apos;s fee.</li>
          </ol>
          <h3>Connect it</h3>
          <ol>
            <li>Sign in at <a href="https://developer.paypal.com/dashboard/applications" target="_blank" rel="noopener noreferrer">developer.paypal.com</a> with your business account.</li>
            <li>Open Apps &amp; Credentials and choose {site}.</li>
            <li>Create an app, and make sure Payouts is ticked.</li>
            <li>Copy its Client ID and Secret here.</li>
          </ol>
          <Form method="post" autoComplete="off" style={{ display: 'grid', gap: 14, maxWidth: 560 }}>
            <label>
              <span className="consignment-label">Test or live</span>
              <select className="consignment-select" name="mode" value={mode} onChange={(event) => setMode(event.target.value)}>
                <option value="test">Test (Sandbox, no real money)</option>
                <option value="live">Live (real money)</option>
              </select>
            </label>
            <label>
              <span className="consignment-label">Client ID</span>
              <input className="consignment-input" name="clientId" required autoComplete="off" spellCheck="false" />
            </label>
            <label>
              <span className="consignment-label">Secret</span>
              <input className="consignment-input" name="secret" type="password" required autoComplete="new-password" />
            </label>
            <div><button type="submit" className="consignment-btn" disabled={busy}>{busy ? 'Checking with PayPal...' : 'Connect PayPal'}</button></div>
          </Form>
        </>
      )}
    </section>
  );
}
