// Paying consignors and sellers from the store's own PayPal account, with
// PayPal's Payouts service (https://developer.paypal.com/docs/payouts/).
//
// Each store enters its own PayPal app's Client ID and Secret. They are kept
// scrambled in storage only this app can read (on the app's installation).
//
// Never paying twice is what most of this file is for:
//  - Every payment is written to a list ("the ledger") BEFORE PayPal is asked.
//    The write only succeeds if nobody else changed the list meanwhile, and a
//    sale already on it can't be added again.
//  - If PayPal's answer is lost, the payment stays on the list as "sending".
//    Asking again uses the same ids, which PayPal answers without paying again.
//  - Sales are only marked paid once PayPal says the money arrived.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const NAMESPACE = 'paypal';
const HOSTS = { live: 'https://api-m.paypal.com', test: 'https://api-m.sandbox.paypal.com' };
// Currencies PayPal pays out in with cents (it has no cents for JPY, HUF, TWD).
const CURRENCIES = ['AUD', 'BRL', 'CAD', 'CHF', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD', 'ILS', 'MXN', 'MYR', 'NOK', 'NZD', 'PHP', 'PLN', 'SEK', 'SGD', 'THB', 'USD'];
// PayPal remembers an id for 30 days; after that asking again could pay again.
const SAFE_RETRY_MS = 25 * 24 * 60 * 60 * 1000;
const IN_FLIGHT_MS = 2 * 60 * 1000;
export const OPEN_STATES = ['sending', 'sent', 'unclaimed'];

export class PaypalError extends Error {
  constructor(message, { status = 400, sure = true } = {}) {
    super(message);
    this.status = status;
    // sure: PayPal certainly did not take the payment.
    this.sure = sure;
  }
}

/* ---------- Storage ---------- */

function secretKey() {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) throw new Error('SHOPIFY_API_SECRET is not set.');
  return Buffer.from(hkdfSync('sha256', secret, 'justconsignin', 'paypal-credentials', 32));
}

export function scramble(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const body = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString('base64url')).join('.');
}

export function unscramble(value) {
  const [iv, tag, body] = String(value).split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', secretKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

const READ = `#graphql
  query PaypalStorage($namespace: String!, $key: String!) {
    currentAppInstallation { id metafield(namespace: $namespace, key: $key) { value compareDigest } }
  }
`;
const WRITE = `#graphql
  mutation SavePaypalStorage($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) { userErrors { code message } }
  }
`;

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(', '));
  return payload.data;
}

async function read(admin, key) {
  const { currentAppInstallation: app } = await graphql(admin, READ, { namespace: NAMESPACE, key });
  return {
    ownerId: app.id,
    digest: app.metafield?.compareDigest ?? null,
    value: app.metafield?.value ? JSON.parse(app.metafield.value) : null,
  };
}

// Saves only if it is still what was read. False: someone else changed it.
async function write(admin, key, { ownerId, digest }, value) {
  const data = await graphql(admin, WRITE, {
    metafields: [{ ownerId, namespace: NAMESPACE, key, type: 'json', value: JSON.stringify(value), compareDigest: digest }],
  });
  const errors = data.metafieldsSet?.userErrors || [];
  if (errors.some((error) => error.code === 'STALE_OBJECT')) return false;
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  return true;
}

async function changeLedger(admin, change) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const saved = await read(admin, 'ledger');
    const next = change(saved.value?.runs || []);
    if (await write(admin, 'ledger', saved, { runs: next.filter((entry) => entry.payments.length) })) return;
  }
  throw new Error('Someone else is changing payouts right now. Try again in a moment.');
}

const readRuns = async (admin) => (await read(admin, 'ledger')).value?.runs || [];

/* ---------- Talking to PayPal ---------- */

const FRIENDLY = {
  INSUFFICIENT_FUNDS: 'There is not enough money in your PayPal balance. Add money in PayPal, then try again.',
  AUTHORIZATION_ERROR: 'PayPal has not turned on Payouts for this account yet. Ask PayPal for Payouts access.',
  NOT_AUTHORIZED: 'PayPal has not turned on Payouts for this account yet. Ask PayPal for Payouts access.',
  PERMISSION_DENIED: 'PayPal has not turned on Payouts for this account yet. Ask PayPal for Payouts access.',
  RECEIVER_UNREGISTERED: 'This email has no PayPal account.',
  RECEIVER_ACCOUNT_LOCKED: 'This person\'s PayPal account is locked.',
  RECEIVER_COUNTRY_NOT_ALLOWED: 'PayPal can\'t pay people in this person\'s country.',
};

async function call(credentials, path, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try {
    response = await fetch(`${HOSTS[credentials.mode]}${path}`, { method, headers, body, signal: AbortSignal.timeout(25000) });
  } catch {
    throw new PaypalError('PayPal did not answer.', { status: 502, sure: false });
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const name = data.name || data.error || '';
  throw Object.assign(new PaypalError(FRIENDLY[name] || data.message || data.error_description || 'PayPal said no.', {
    status: 502,
    // A server error, or "already used this id", may still have gone through.
    sure: response.status < 500 && response.status !== 409 && name !== 'USER_BUSINESS_ERROR' && !/duplicate/i.test(JSON.stringify(data)),
  }), { httpStatus: response.status });
}

async function token(credentials) {
  try {
    const data = await call(credentials, '/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    return data.access_token;
  } catch (error) {
    // Nothing has been sent yet, so this never leaves a payment in doubt.
    throw new PaypalError(error.httpStatus === 401
      ? 'PayPal did not accept the Client ID and Secret. Check them, and that Test or Live matches.'
      : error.message, { status: 502, sure: true });
  }
}

// The same run always makes the same request: PayPal relies on that to
// recognize a repeat.
export function payoutRequest(entry) {
  return {
    sender_batch_header: {
      sender_batch_id: entry.id,
      email_subject: `You've been paid by ${entry.storeName}`.slice(0, 255),
      email_message: `${entry.storeName} sent you a payout for your sold items.`.slice(0, 1000),
    },
    items: entry.payments.map((payment) => ({
      recipient_type: 'EMAIL',
      receiver: payment.email,
      amount: { value: payment.total.toFixed(2), currency: entry.currency },
      sender_item_id: payment.id,
      note: `${payment.items.length} sold item${payment.items.length === 1 ? '' : 's'}`,
    })),
  };
}

async function submit(credentials, entry) {
  const access = await token(credentials);
  const data = await call(credentials, '/v1/payments/payouts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': entry.id },
    body: JSON.stringify(payoutRequest(entry)),
  });
  const batchId = data.batch_header?.payout_batch_id;
  if (!batchId) throw new PaypalError('PayPal did not confirm the payout.', { status: 502, sure: false });
  return batchId;
}

/* ---------- Connecting ---------- */

async function credentialsOf(admin) {
  const saved = (await read(admin, 'account')).value;
  if (!saved?.secret) return null;
  try {
    return { mode: saved.mode, clientId: saved.clientId, secret: unscramble(saved.secret) };
  } catch {
    return null; // the app's own key changed: the store connects again
  }
}

// What the screens may know. Never the secret.
export async function paypalStatus(admin) {
  const saved = (await read(admin, 'account')).value;
  if (!saved?.secret || !(await credentialsOf(admin))) return { connected: false };
  return { connected: true, mode: saved.mode, clientIdEnd: saved.clientId.slice(-4), connectedAt: saved.connectedAt };
}

async function assertNothingOpen(admin) {
  if ((await openPayments(admin)).some((payment) => OPEN_STATES.includes(payment.state))) {
    throw new PaypalError('Some PayPal payouts are still on their way. Wait for them to finish first.');
  }
}

export async function connectPaypal(admin, input) {
  const credentials = {
    mode: input.mode === 'live' ? 'live' : 'test',
    clientId: String(input.clientId || '').trim(),
    secret: String(input.secret || '').trim(),
  };
  if (!/^[\w-]{20,200}$/.test(credentials.clientId) || !/^[\w-]{20,200}$/.test(credentials.secret)) {
    throw new PaypalError('Paste the full Client ID and Secret from PayPal.');
  }
  await assertNothingOpen(admin);
  await token(credentials);
  const saved = await read(admin, 'account');
  const ok = await write(admin, 'account', saved, {
    mode: credentials.mode, clientId: credentials.clientId, secret: scramble(credentials.secret), connectedAt: new Date().toISOString(),
  });
  if (!ok) throw new PaypalError('Someone else just changed this. Refresh and try again.');
}

export async function disconnectPaypal(admin) {
  await assertNothingOpen(admin);
  await write(admin, 'account', await read(admin, 'account'), {});
}

/* ---------- Paying ---------- */

export async function openPayments(admin) {
  return (await readRuns(admin)).flatMap((entry) => entry.payments.map((payment) => ({
    ...payment, runId: entry.id, mode: entry.mode, currency: entry.currency, createdAt: entry.createdAt, batchId: entry.batchId || '',
  })));
}

// Sales that are on their way to being paid, so nothing else may pay them.
export async function lockedItemIds(admin) {
  return new Set((await openPayments(admin))
    .filter((payment) => OPEN_STATES.includes(payment.state))
    .flatMap((payment) => payment.items.map((item) => item.id)));
}

const patchRun = (admin, runId, patch) => changeLedger(admin, (runs) => runs.map((entry) => (entry.id === runId ? patch(entry) : entry)));

// payments: [{ consignor, email, total, items: [{ id, amount }] }], already
// checked. stillUnpaid(itemIds) reads the store again, after the sales are
// locked, so a payout recorded a moment ago can't be paid a second time.
export async function sendPayouts(admin, { payments, currency, storeName, stillUnpaid }) {
  if (!CURRENCIES.includes(currency)) throw new PaypalError(`PayPal payouts are not available in ${currency} here.`);
  const credentials = await credentialsOf(admin);
  if (!credentials) throw new PaypalError('Connect PayPal in Settings first.');
  const stamp = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  const entry = {
    id: `jci-${stamp}`,
    mode: credentials.mode,
    currency,
    storeName: storeName || 'the store',
    createdAt: new Date().toISOString(),
    payments: payments.map((payment) => ({
      id: `payout-${payment.consignor.number}-${stamp}`,
      consignorId: payment.consignor.id,
      name: `${payment.consignor.firstName} ${payment.consignor.lastName}`.trim(),
      email: payment.email,
      total: payment.total,
      items: payment.items,
      state: 'sending',
    })),
  };
  const ids = new Set(entry.payments.flatMap((payment) => payment.items.map((item) => item.id)));
  const people = new Set(entry.payments.map((payment) => payment.consignorId));
  await changeLedger(admin, (runs) => {
    const taken = runs.some((other) => other.payments.some((payment) => OPEN_STATES.includes(payment.state)
      && payment.items.some((item) => ids.has(item.id))));
    if (taken) throw new PaypalError('Some of these are already being paid. Refresh the list.', { status: 409 });
    // Old failed or test notes about the same people make way for this one.
    return [...runs.map((other) => ({
      ...other,
      payments: other.payments.filter((payment) => OPEN_STATES.includes(payment.state) || !people.has(payment.consignorId)),
    })), entry];
  });

  const drop = () => changeLedger(admin, (runs) => runs.filter((other) => other.id !== entry.id));
  try {
    if (!(await stillUnpaid([...ids]))) throw new PaypalError('Some of these were just paid. Refresh the list.', { status: 409 });
  } catch (error) {
    await drop();
    throw error;
  }
  let batchId;
  try {
    batchId = await submit(credentials, entry);
  } catch (error) {
    if (error.sure) {
      await drop();
      throw error;
    }
    // Not known: it stays listed as "sending" and is checked again later.
    return { unsure: true };
  }
  await patchRun(admin, entry.id, (run) => ({
    ...run, batchId, payments: run.payments.map((payment) => ({ ...payment, state: 'sent' })),
  }));
  return { unsure: false };
}

const FAILED = ['FAILED', 'RETURNED', 'REFUNDED', 'BLOCKED', 'REVERSED', 'DENIED', 'CANCELED'];

// PayPal's answer for one run, by payment id: { state, reference, error }.
export function readBatch(entry, batch) {
  const results = {};
  const whole = batch.batch_header?.batch_status;
  for (const payment of entry.payments) {
    const found = (batch.items || []).find((item) => item.payout_item?.sender_item_id === payment.id);
    const status = found?.transaction_status || (FAILED.includes(whole) ? whole : '');
    if (status === 'SUCCESS') results[payment.id] = { state: 'paid', reference: found.transaction_id || '' };
    else if (status === 'UNCLAIMED') results[payment.id] = { state: 'unclaimed' };
    else if (FAILED.includes(status)) {
      results[payment.id] = {
        state: 'failed',
        error: status === 'RETURNED'
          ? 'Not claimed in time, so PayPal sent the money back to you.'
          : FRIENDLY[found?.errors?.name] || found?.errors?.message || 'PayPal could not send this payment.',
      };
    } else results[payment.id] = { state: 'sent' };
  }
  return results;
}

async function batchOf(credentials, batchId) {
  const access = await token(credentials);
  return call(credentials, `/v1/payments/payouts/${encodeURIComponent(batchId)}?page_size=1000`, { headers: { Authorization: `Bearer ${access}` } });
}

// Asks PayPal about everything still open. record(payment, reference) marks
// the sales paid, and must be safe to repeat.
export async function refreshPayouts(admin, record) {
  const runs = (await readRuns(admin)).filter((entry) => entry.payments.some((payment) => OPEN_STATES.includes(payment.state)));
  if (!runs.length) return { paid: 0, problem: '' };
  const credentials = await credentialsOf(admin);
  if (!credentials) return { paid: 0, problem: 'Connect PayPal again to check payouts that are on their way.' };
  let paid = 0;
  let problem = '';
  for (const run of runs) {
    try {
      if (run.mode !== credentials.mode) throw new Error('These payouts were sent from a different PayPal connection.');
      let { batchId } = run;
      if (!batchId) {
        const age = Date.now() - Date.parse(run.createdAt);
        if (age < IN_FLIGHT_MS) continue;
        if (age > SAFE_RETRY_MS) throw new Error('Check this payout in PayPal: it is too old to check from here.');
        batchId = await submit(credentials, run);
      }
      const results = readBatch(run, await batchOf(credentials, batchId));
      for (const payment of run.payments) {
        const result = results[payment.id];
        if (result.state !== 'paid' || !OPEN_STATES.includes(payment.state)) continue;
        if (run.mode === 'test') result.state = 'tested';
        else {
          await record(payment, result.reference);
          paid += 1;
        }
      }
      await patchRun(admin, run.id, (entry) => ({
        ...entry,
        batchId,
        payments: entry.payments
          .map((payment) => (OPEN_STATES.includes(payment.state) ? { ...payment, ...results[payment.id] } : payment))
          .filter((payment) => payment.state !== 'paid'),
      }));
    } catch (error) {
      console.error('Could not check a PayPal payout', error?.message);
      problem = error.message;
    }
  }
  return { paid, problem };
}

// Clears a finished note, or a payment PayPal never confirmed once the store
// has looked in PayPal and seen that it was not sent.
export async function clearPayment(admin, paymentId) {
  await changeLedger(admin, (runs) => runs.map((entry) => ({
    ...entry,
    payments: entry.payments.filter((payment) => {
      if (payment.id !== paymentId) return true;
      if (!OPEN_STATES.includes(payment.state)) return false;
      if (entry.batchId || Date.now() - Date.parse(entry.createdAt) < IN_FLIGHT_MS) {
        throw new PaypalError('PayPal has this payment. Wait for it to finish.');
      }
      return false;
    }),
  })));
}
