/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Plus } from 'lucide-react';
import { buyPhotoPack, photoPacks } from '../../lib/photoCheck';

const cost = (amount) => `$${amount.toFixed(2)}`;
// How much less each credit costs than in the smallest pack, in percent.
const saving = (pack, smallest) => (smallest.price > 0 ? Math.round((1 - (pack.price / pack.credits) / (smallest.price / smallest.credits)) * 100) : 0);

// Buy more photo credits. The price comes from the store's Shopify plan.
export default function BuyCredits({ open: startOpen, onBought }) {
  const [open, setOpen] = useState(startOpen);
  const [offer, setOffer] = useState(null);
  const [credits, setCredits] = useState(10);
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
    if (order.current?.credits !== credits) order.current = { id: crypto.randomUUID(), credits };
    try {
      const result = await buyPhotoPack(order.current.id, credits);
      if (result.status !== 'done') {
        setDone('Shopify hasn’t confirmed this yet. Don’t buy again. Come back to this page in a few minutes and your credits will be here.');
        return;
      }
      order.current = null;
      setDone(`${credits} credits added.`);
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

  if (done) return <p className="buy-credits-done" role="status"><CircleCheck size={18} />{done}</p>;
  if (!open) return <button type="button" className="photo-start-again" onClick={() => setOpen(true)}><Plus size={16} />Buy more credits</button>;
  const chosen = offer?.packs.find((pack) => pack.credits === credits);
  return (
    <div className="photo-start-box buy-credits">
      <h3>Buy more credits</h3>
      <p>A photo with a price takes 1 credit. Just writing the listing takes ½.</p>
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
          <div className="photo-start-prices buy-credits-packs" role="group" aria-label="How many to buy">
            {offer.packs.map((pack) => (
              <button key={pack.credits} type="button" className={pack.credits === credits ? 'on' : ''} aria-pressed={pack.credits === credits} disabled={busy} onClick={() => setCredits(pack.credits)}>
                <span>{pack.credits} credits</span><strong>{cost(pack.price)}</strong><small>{saving(pack, offer.packs[0]) ? `Save ${saving(pack, offer.packs[0])}%` : pack.price > 0 && `${cost(pack.price / pack.credits)} each`}</small>
              </button>
            ))}
          </div>
          <button type="button" className="consignment-btn buy-credits-go" disabled={busy} onClick={buy}>{busy ? 'Adding…' : `Buy ${credits} for ${cost(chosen.price)} USD`}</button>
          <p>{offer.testStore ? 'This is a test store, so Shopify won’t charge it.' : 'This goes on your next Shopify bill.'} Credits you buy don’t run out at the end of the month.</p>
        </>
      )}
    </div>
  );
}
