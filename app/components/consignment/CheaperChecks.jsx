/* eslint-disable react/prop-types */
import { useState } from 'react';
import { checkPhotos, readyToRead } from '../../lib/photoCheck';
import { price } from './CheckCosts';
import { money } from './PhotoParts';

const READERS = [['cheaper', 'Middle one'], ['cheapest', 'Cheapest one']];

// Owner's store only: the same photos read by the cheaper models, to see
// whether their answers are good enough to switch to. Nothing in the form
// changes.
export default function CheaperChecks({ photos, state, details = '' }) {
  const [tries, setTries] = useState({});
  const set = (reader, value) => setTries((current) => ({ ...current, [reader]: value }));
  async function run(reader) {
    set(reader, { busy: true });
    try {
      await Promise.all(photos.map(readyToRead));
      const { answer, cost } = await checkPhotos(photos, { state, reader, details });
      set(reader, { answer, cost });
    } catch (problem) {
      set(reader, { error: problem.message });
    }
  }
  return (
    <div className="cheaper-checks">
      <h3>Would a cheaper one do?</h3>
      <p>Checks the same photos again with a cheaper AI model, so you can compare. Your form won’t change.</p>
      {READERS.map(([reader, name]) => {
        const { busy, answer, cost, error } = tries[reader] || {};
        return (
          <div key={reader} className="photo-start-box" aria-live="polite">
            <h3>{name}{answer && `: ${price(cost)}`}</h3>
            {answer && !answer.isItem && <p>It couldn’t tell what this is.</p>}
            {answer?.isItem && (
              <>
                <p><b>{answer.item.description}</b></p>
                {!answer.noPrice && <p><b>{answer.price ? `${money(answer.price.low, answer.currency)}, ${money(answer.price.middle, answer.currency)}, ${money(answer.price.high, answer.currency)}` : 'Not sure enough to suggest a price'}</b></p>}
                {answer.why && <p>{answer.why}</p>}
                {answer.found.length > 0 && <p>{answer.found.some((entry) => entry.same) ? 'Found the same item' : 'Only found similar ones'}: {answer.found.filter((entry) => entry.same === answer.found[0].same).map((entry) => `${entry.site} ${money(entry.local || entry.amount, entry.local ? answer.currency : entry.currency)}`).join(', ')}</p>}
                <p className="cheaper-text">{answer.text}</p>
              </>
            )}
            {error && <p className="photo-start-error" role="alert">{error}</p>}
            {!answer && <button type="button" className="consignment-btn secondary" disabled={busy} onClick={() => run(reader)}>{busy ? 'Checking, up to a minute…' : error ? 'Try again' : 'Try it'}</button>}
          </div>
        );
      })}
    </div>
  );
}
