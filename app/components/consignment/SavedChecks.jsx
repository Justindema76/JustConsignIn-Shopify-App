/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Camera, ChevronRight, Trash2 } from 'lucide-react';
import { removeSavedCheck, savedChecks } from '../../lib/photoCheck';
import { money } from './PhotoParts';

const FIRST = 5;
const day = (value) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function priceOf({ price, currency }) {
  if (!price) return 'No price yet';
  return price.low === price.high ? money(price.low, currency) : `${money(price.low, currency)} to ${money(price.high, currency)}`;
}

// Everything this store has checked, newest first. Opening one costs nothing.
// folded: just a button until they ask, for pages with a form below.
export default function SavedChecks({ onOpen, folded = false }) {
  const [checks, setChecks] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(!folded);
  const [all, setAll] = useState(false);
  const [removing, setRemoving] = useState('');

  useEffect(() => {
    let here = true;
    savedChecks().then((next) => here && setChecks(next), (problem) => here && setError(problem.message));
    return () => { here = false; };
  }, []);

  async function remove(id) {
    setError('');
    try {
      await removeSavedCheck(id);
      setChecks((current) => current.filter((check) => check.id !== id));
    } catch (problem) {
      setError(problem.message);
    }
    setRemoving('');
  }

  if (!checks?.length) return error && !folded ? <p className="photo-start-error" role="alert">Your saved checks didn’t load. {error}</p> : null;
  return (
    <div className="saved-checks">
      {folded
        ? <button type="button" className="photo-start-again" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide saved checks' : `Use one you already checked (${checks.length})`}</button>
        : <h3>Saved checks</h3>}
      {error && <p className="photo-start-error" role="alert">{error}</p>}
      {open && (
        <ul>
          {checks.slice(0, all ? checks.length : FIRST).map((check) => (
            <li key={check.id}>
              {removing === check.id ? (
                <div className="saved-check-remove">
                  <span>Remove this check? Its photos stay in your Shopify files.</span>
                  <button type="button" className="consignment-btn secondary" onClick={() => remove(check.id)}>Remove</button>
                  <button type="button" className="consignment-btn secondary" onClick={() => setRemoving('')}>Keep</button>
                </div>
              ) : (
                <>
                  <button type="button" className="saved-check-open" onClick={() => onOpen(check)}>
                    {check.photos[0] ? <img src={check.photos[0].url} alt="" loading="lazy" /> : <span className="saved-check-blank"><Camera size={20} /></span>}
                    <span className="saved-check-text">
                      <strong>{check.answer.item.description}</strong>
                      <span><b>{priceOf(check.answer)}</b> · {day(check.updatedAt)}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  <button type="button" className="saved-check-bin" aria-label={`Remove ${check.answer.item.description}`} onClick={() => setRemoving(check.id)}><Trash2 size={17} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && !all && checks.length > FIRST && <button type="button" className="photo-start-again" onClick={() => setAll(true)}>Show all {checks.length}</button>}
    </div>
  );
}
