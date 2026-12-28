/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Plus } from 'lucide-react';
import { buyPhotoPack, photoPacks } from '../../lib/photoCheck';

const cost = (amount) => `$${amount.toFixed(2)}`;

// Buy more photo checks. The price comes from the store's Shopify plan.
export default function BuyChecks({ open: startOpen, onBought }) {
  const [open, setOpen] = useState(startOpen);
  const [offer, setOffer] = useState(null);
  const [checks, setChecks] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const order = useRef(null);

  useEffect(() => {
    if (!open || offer) return undefined;
    let here = true;
    photoPacks().then((next) => here && setOffer(next), (problem) => here && setError(problem.message));
    return () => { here = false; };
  }, [open, offer]);

  function retry() { setError(''); setOffer(null); setOpen(false); setTimeout(() => setOpen(true)); }

  async function buy() {
    setBusy(true);
    setError('');
    // A new id for each choice; the same one if this has to be sent again.
    if (order.current?.checks !== checks) order.current = { id: crypto.randomUUID(), checks };
    try {
      const result = await buyPhotoPack(order.current.id, checks);
      if (result.status !== 'done') {
        setDone('Shopify hasn’t confirmed this yet. Don’t buy again. Come back to this page in a few minutes and your checks will be here.');
        return;
      }
      order.current = null;
      setDone(`${checks} photo checks added.`);
      setOpen(false);
      onBought?.({ extra: result.extra });
    } catch (problem) {
      // A clear no means nothing was charged, so the next try is a new order.
      if (problem.answered) order.current = null;
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p className="buy-checks-done" role="status"><CircleCheck size={18} />{done}</p>;
  if (!open) return <button type="button" className="photo-start-again" onClick={() => setOpen(true)}><Plus size={16} />Buy more photo checks</button>;
  const chosen = offer?.packs.find((pack) => pack.checks === checks);
  return (
    <div className="photo-start-box buy-checks">
      <h3>Buy more photo checks</h3>
      {error && <p className="photo-start-error" role="alert">{error}</p>}
      {!offer && !error && <p role="status">Getting the price…</p>}
      {!offer && error && <button type="button" className="consignment-btn secondary" onClick={retry}>Try again</button>}
      {offer?.state === 'trial' && <p>You can buy more once your free trial ends on {new Date(offer.until).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}.</p>}
      {offer?.state === 'plan' && (
        <>
          <p>Buying more is new, so your plan has to be picked again first. Shopify shows you the price before you approve it.</p>
          <button type="button" className="consignment-btn" onClick={() => window.open(offer.planUrl, '_top')}>Update my plan</button>
        </>
      )}
      {offer?.state === 'ready' && (
        <>
          <div className="photo-start-prices" role="group" aria-label="How many to buy">
            {offer.packs.map((pack) => (
              <button key={pack.checks} type="button" className={pack.checks === checks ? 'on' : ''} aria-pressed={pack.checks === checks} disabled={busy} onClick={() => setChecks(pack.checks)}>
                <span>{pack.checks} checks</span><strong>{cost(pack.price)}</strong>
              </button>
            ))}
          </div>
          <button type="button" className="consignment-btn buy-checks-go" disabled={busy} onClick={buy}>{busy ? 'Adding…' : `Buy ${checks} for ${cost(chosen.price)} USD`}</button>
          <p>{offer.testStore ? 'This is a test store, so Shopify won’t charge it.' : 'This goes on your next Shopify bill.'} Checks you buy don’t run out at the end of the month.</p>
        </>
      )}
    </div>
  );
}
