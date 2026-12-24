/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { clearPaypalPayment, getPayList, payMany, refreshPaypal, setPayoutCheck, setPayoutEmail } from '../../consignmentApi';
import { localToday, money } from '../../lib/consignmentHelpers';
import WhoTag from './WhoTag';

const METHODS = ['E-transfer', 'Cash', 'Cheque', 'Other'];
const OPEN = ['sending', 'sent', 'unclaimed'];
const PAYPAL_STATES = {
  sending: 'Not confirmed by PayPal yet',
  sent: 'On its way',
  unclaimed: 'Waiting for them to claim it in PayPal',
  failed: 'Not paid',
  tested: 'Test worked. No money moved, and nothing was marked paid.',
};

function shortDate(value) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}
const plural = (count, word, more = `${word}s`) => `${count} ${count === 1 ? word : more}`;
const sum = (rows) => Math.round(rows.reduce((total, row) => total + row.amount, 0) * 100) / 100;

function EmailLine({ person, onSaved }) {
  const saved = person.sellerApplication?.payoutEmail || '';
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(saved);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await setPayoutEmail(person.id, email);
      await onSaved();
      setEditing(false);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <span className="paylist-email">
        {saved || 'No PayPal email'}{' '}
        <button type="button" className="consignment-link-button" onClick={() => setEditing(true)}>{saved ? 'Change' : 'Add'}</button>
      </span>
    );
  }
  return (
    <form className="paylist-email" onSubmit={save}>
      <input className="consignment-input" type="email" value={email} aria-label={`PayPal email for ${person.firstName} ${person.lastName}`} onChange={(event) => setEmail(event.target.value)} />
      <button type="submit" className="consignment-btn" disabled={busy}>Save</button>
      <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      {error && <b role="alert">{error}</b>}
    </form>
  );
}

export default function PayList({ items, consignors, onOpenConsignor, onPaid }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [skipped, setSkipped] = useState([]);
  const [method, setMethod] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    let next = await getPayList();
    if (next.payments.some((payment) => OPEN.includes(payment.state))) {
      const result = await refreshPaypal(localToday());
      if (result.problem) setError(result.problem);
      if (result.paid) await onPaid?.();
      next = await getPayList();
    }
    setData(next);
    setMethod((current) => current || (next.paypal.connected ? 'PayPal' : 'E-transfer'));
  }, [onPaid]);

  useEffect(() => {
    load().catch((reason) => setError(reason.message));
    // Loads once when the page opens; the buttons refresh it after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(work) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (reason) {
      setError(reason.message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return <div className="consignment-card">{error || 'Checking orders and deliveries...'}</div>;
  }

  const itemById = new Map(items.map((item) => [item.id, item]));
  const personById = new Map(consignors.map((person) => [person.id, person]));
  const locked = new Set(data.payments.filter((payment) => OPEN.includes(payment.state)).flatMap((payment) => payment.items.map((item) => item.id)));
  const rows = data.rows.filter((row) => !locked.has(row.itemId) && itemById.has(row.itemId) && personById.has(row.consignorId));
  const ready = rows.filter((row) => row.key === 'ready');
  const waiting = rows.filter((row) => row.key === 'waiting').sort((a, b) => (a.readyOn || '9').localeCompare(b.readyOn || '9'));
  const look = rows.filter((row) => row.key === 'look');

  const people = [...new Set(ready.map((row) => row.consignorId))].map((id) => {
    const mine = ready.filter((row) => row.consignorId === id);
    const person = personById.get(id);
    return { person, rows: mine, total: sum(mine), online: mine[0].online, email: person.sellerApplication?.payoutEmail || '' };
  }).filter((entry) => entry.total > 0).sort((a, b) => b.total - a.total);
  const withPaypal = method === 'PayPal';
  const canPay = (entry) => !withPaypal || Boolean(entry.email);
  const chosen = people.filter((entry) => canPay(entry) && !skipped.includes(entry.person.id));
  const total = Math.round(chosen.reduce((amount, entry) => amount + entry.total, 0) * 100) / 100;
  const testing = withPaypal && data.paypal.mode === 'test';

  const pay = () => run(async () => {
    const result = await payMany({
      method,
      payoutDate: localToday(),
      payments: chosen.map((entry) => ({
        consignorId: entry.person.id, itemIds: entry.rows.map((row) => row.itemId), total: entry.total, email: entry.email,
      })),
    });
    setConfirming(false);
    await onPaid?.();
    await load();
    if (withPaypal) {
      setNotice(result.unsure
        ? 'PayPal did not confirm this yet. It will be checked again. Nobody will be paid twice.'
        : 'Sent to PayPal. Sales are marked paid once PayPal says the money arrived.');
    } else setNotice(`${plural(chosen.length, 'person', 'people')} marked paid: ${money(total)}.`);
  });

  const change = (itemId, value) => run(async () => {
    await setPayoutCheck(itemId, value);
    await load();
  });

  const personName = (person) => `${person.firstName} ${person.lastName}`.trim();

  const group = (title, note, list) => list.length > 0 && (
    <section className="consignment-card paylist-card">
      <h3>{title}</h3>
      <p>{note}</p>
      {list.map((entry) => (
        <div className="paylist-person" key={entry.person.id}>
          <input
            type="checkbox"
            aria-label={`Pay ${personName(entry.person)}`}
            disabled={confirming || !canPay(entry)}
            checked={chosen.includes(entry)}
            onChange={() => setSkipped((current) => (current.includes(entry.person.id) ? current.filter((id) => id !== entry.person.id) : [...current, entry.person.id]))}
          />
          <div>
            <button type="button" className="consignment-link-button" onClick={() => onOpenConsignor(entry.person.id)}>{personName(entry.person)}</button>
            <small>{entry.rows.map((row) => itemById.get(row.itemId).description || itemById.get(row.itemId).itemNumber).join(', ')}</small>
            {withPaypal && !confirming && <EmailLine key={entry.email} person={entry.person} onSaved={async () => { await onPaid?.(); }} />}
          </div>
          <span>{plural(entry.rows.length, 'sale')}</span>
          <strong>{money(entry.total)}</strong>
        </div>
      ))}
    </section>
  );

  const saleRow = (row) => {
    const person = personById.get(row.consignorId);
    return (
      <div className="paylist-sale" key={row.itemId}>
        <div>
          <b>{itemById.get(row.itemId).description || itemById.get(row.itemId).itemNumber}</b>
          <small>{personName(person)} <WhoTag consignor={person} /></small>
        </div>
        <span>{row.reason}{row.readyOn ? ` until ${shortDate(row.readyOn)}` : ''}</span>
        <strong>{money(row.amount)}</strong>
        <div className="paylist-actions">
          {row.canMark && <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => change(row.itemId, { deliveredAt: localToday() })}>Mark as delivered</button>}
          <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => change(row.itemId, { hold: !row.hold })}>{row.hold ? 'Take off hold' : 'Hold'}</button>
        </div>
      </div>
    );
  };

  return (
    <div className="paylist">
      <div className="paylist-boxes">
        <div className="consignment-card"><span>Ready to pay</span><strong>{money(sum(ready))}</strong><small>{plural(people.length, 'person', 'people')}</small></div>
        <div className="consignment-card"><span>Waiting</span><strong>{money(sum(waiting))}</strong><small>{plural(waiting.length, 'sale')} not delivered yet, or not long enough ago</small></div>
        <div className="consignment-card"><span>Needs a look</span><strong>{money(sum(look))}</strong><small>{plural(look.length, 'sale')}</small></div>
      </div>

      {error && <div className="consignment-card paylist-error" role="alert">{error}</div>}
      {notice && <div className="consignment-card" role="status">{notice}</div>}
      {data.ordersFailed && <div className="consignment-card paylist-error">Some orders could not be read from Shopify, so their sales are under Needs a look.</div>}

      {data.payments.length > 0 && (
        <section className="consignment-card paylist-card">
          <div className="paylist-title">
            <h3>PayPal payouts</h3>
            <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => run(load)}>Check again</button>
          </div>
          {data.payments.map((payment) => {
            const stuck = payment.state === 'sending' && !payment.batchId;
            return (
              <div className="paylist-sale" key={payment.id}>
                <div><b>{payment.name}</b><small>{payment.email}{payment.mode === 'test' ? ' · Test' : ''}</small></div>
                <span>{PAYPAL_STATES[payment.state]}{payment.error ? `. ${payment.error}` : ''}</span>
                <strong>{money(payment.total)}</strong>
                <div className="paylist-actions">
                  {!OPEN.includes(payment.state) && <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => run(async () => { await clearPaypalPayment(payment.id); await load(); })}>Clear</button>}
                  {stuck && clearing !== payment.id && <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setClearing(payment.id)}>It was not sent</button>}
                  {stuck && clearing === payment.id && (
                    <>
                      <small>Look in PayPal first. If it was sent, they could be paid twice.</small>
                      <button type="button" className="consignment-btn secondary" onClick={() => setClearing('')}>Cancel</button>
                      <button type="button" className="consignment-btn danger" disabled={busy} onClick={() => run(async () => { await clearPaypalPayment(payment.id); setClearing(''); await load(); })}>I checked, put it back</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {people.length === 0 && <div className="consignment-card">Nobody is ready to be paid right now.</div>}
      {group('In-store consignors', 'Ready as soon as their item sells.', people.filter((entry) => !entry.online))}
      {group('Online sellers', 'Ready once the item is delivered and your wait after delivery is over.', people.filter((entry) => entry.online))}

      {people.length > 0 && (
        <section className="consignment-card paylist-pay">
          {!confirming ? (
            <>
              <label>
                <span className="consignment-label">Pay with</span>
                <select className="consignment-select" value={method} onChange={(event) => setMethod(event.target.value)}>
                  {data.paypal.connected && <option value="PayPal">PayPal{data.paypal.mode === 'test' ? ' (test)' : ''}</option>}
                  {METHODS.map((entry) => <option key={entry}>{entry}</option>)}
                </select>
              </label>
              {!data.paypal.connected && <button type="button" className="consignment-link-button" onClick={() => navigate('/app/settings/paypal')}>Connect PayPal to pay everyone at once</button>}
              <button type="button" className="consignment-btn" disabled={busy || !chosen.length} onClick={() => setConfirming(true)}>
                {chosen.length ? `Pay ${plural(chosen.length, 'person', 'people')} ${money(total)}` : 'Choose who to pay'}
              </button>
            </>
          ) : (
            <div className="paylist-confirm">
              <h3>{withPaypal ? `Send ${money(total)} with PayPal${testing ? ' (test, no real money)' : ''}?` : `Mark ${money(total)} as paid by ${method}?`}</h3>
              <ul>{chosen.map((entry) => <li key={entry.person.id}><b>{personName(entry.person)}</b>{withPaypal && ` · ${entry.email}`} <strong>{money(entry.total)}</strong></li>)}</ul>
              <p>{withPaypal
                ? 'Check the emails. Money sent to a wrong email may not come back. PayPal adds its fee to what you pay.'
                : 'This only records the payment. Send the money yourself.'}</p>
              <div className="paylist-actions">
                <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
                <button type="button" className="consignment-btn" disabled={busy} onClick={pay}>{busy ? 'Working...' : withPaypal ? `Send ${money(total)}` : 'Mark as paid'}</button>
              </div>
            </div>
          )}
        </section>
      )}

      {look.length > 0 && <section className="consignment-card paylist-card"><h3>Needs a look</h3><p>These are never paid by themselves.</p>{look.map(saleRow)}</section>}
      {waiting.length > 0 && <section className="consignment-card paylist-card"><h3>Waiting</h3><p>These move up to the pay list on their own.</p>{waiting.map(saleRow)}</section>}
    </div>
  );
}
