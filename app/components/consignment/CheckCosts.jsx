/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { photoCosts } from '../../lib/photoCheck';

export const price = (amount) => (amount < 1 ? `${(amount * 100).toFixed(1).replace('.0', '')}¢` : `$${amount.toFixed(2)}`);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Costs({ costs }) {
  const { average, checks, lowest, highest, last, month, cutOff, google } = costs;
  if (!last) return <p>Nothing yet. The next photo check will show up here.</p>;
  return (
    <>
      <div className="check-costs-grid">
        <div><span>Average check</span><strong>{checks ? price(average) : 'None yet'}</strong><small>{checks > 1 ? `${checks} so far, ${price(lowest)} to ${price(highest)}` : count(checks, 'finished check')}</small></div>
        <div><span>Last check</span><strong>{price(last.cost)}</strong><small>{last.finished ? `${count(last.photos, 'photo')}, ${last.searches} web ${last.searches === 1 ? 'search' : 'searches'}` : 'It was cut off'}</small></div>
        <div><span>This month</span><strong>${month.cost.toFixed(2)}</strong><small>{count(month.checks, 'check')}</small></div>
      </div>
      {month.stores.length > 0 && (
        <table>
          <thead><tr><th scope="col">Store this month</th><th scope="col">Checks</th><th scope="col">Cost</th></tr></thead>
          <tbody>{month.stores.map((store) => <tr key={store.name}><td>{store.name}</td><td>{store.checks}</td><td>${store.cost.toFixed(2)}</td></tr>)}</tbody>
        </table>
      )}
      {cutOff > 0 && <p>{count(cutOff, 'check')} this month got cut off and may have cost a bit more than shown.</p>}
      {google && <p>Google photo matches this month: {google.used} of {google.limit} free ones used. It stops there, so Google never charges you.</p>}
      <p>US dollars, worked out from Claude’s price list. The bill in the Claude Console is the final number.</p>
    </>
  );
}

// What photo checks cost to run. Only the app owner's store gets this.
// latest: what the check on the screen just cost, in dollars.
export default function CheckCosts({ latest = null, className = '', children = null }) {
  const [open, setOpen] = useState(false);
  const [costs, setCosts] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let here = true;
    setError('');
    photoCosts().then((next) => here && setCosts(next), (problem) => here && setError(problem.message));
    return () => { here = false; };
  }, [open]);

  return (
    <section className={`photo-start check-costs ${className}`}>
      <h2>{latest ? `This check cost you ${price(latest)}` : 'What checks cost you'}</h2>
      <p>Stores never see this.</p>
      {open && (error ? <p className="photo-start-error" role="alert">{error}</p> : costs ? <Costs costs={costs} /> : <p role="status">Loading…</p>)}
      <button type="button" className="photo-start-again" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide costs' : latest ? 'Show all costs' : 'Show costs'}</button>
      {children}
    </section>
  );
}
