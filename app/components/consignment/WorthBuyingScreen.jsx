/* eslint-disable react/prop-types */
import { useState } from 'react';
import { Camera, CircleX, RotateCcw, ShoppingBag, ThumbsUp, TriangleAlert } from 'lucide-react';
import { FULL_CREDIT, buyVerdict, soldLikeThis } from '../../lib/photoAnswer';
import CheckCosts from './CheckCosts';
import Header from './Header';
import CheaperChecks from './CheaperChecks';
import { ItemDetails, MoreDetails, SavedNote } from './ItemDetails';
import SavedChecks from './SavedChecks';
import { PhotoButton, PhotoButtons, PhotoPicked, PhotoReading, PhotoSources, InCurrency, money, moneySign } from './PhotoParts';
import { usePhotoCheck } from './usePhotoCheck';

const STEPS = ['Looking at the picture', 'Finding what it is', 'Checking prices'];

function Verdict({ price, cost, verdict, dollars }) {
  const profit = (amount) => dollars(Math.round(amount - Number(cost)));
  const make = `You’d make about ${profit(price.low) === profit(price.high) ? profit(price.low) : `${profit(price.low)} to ${profit(price.high)}`}, before fees and shipping.`;
  const say = {
    buy: { Icon: ThumbsUp, title: 'Worth buying', text: make },
    maybe: { Icon: TriangleAlert, title: 'Only if they drop the price', text: `${make} Try to get it for ${dollars(verdict.most)} or less.` },
    skip: { Icon: CircleX, title: 'Leave it', text: 'After fees and shipping you’d likely make nothing, or lose money.' },
  }[verdict.tone];
  return <div className={`worth-answer ${verdict.tone}`} role="status"><say.Icon size={26} /><div><strong>{say.title}</strong><p>{say.text}</p></div></div>;
}

// For someone out shopping: is this worth buying to resell?
export default function WorthBuyingScreen({ usage, onUsed, items, onBack, onBought }) {
  const [cost, setCost] = useState('');
  const check = usePhotoCheck({ onUsed });
  const { stage, answer, photos } = check;
  const price = answer?.price;
  const dollars = (amount) => money(amount, answer?.currency);
  const verdict = price ? buyVerdict(price, cost) : null;
  return (
    <>
      <Header eyebrow="Out shopping" title="Worth buying?" onBack={onBack} />
      <div className="consignment-body">
        <section className="photo-start worth" aria-live="polite">
          {stage === 'start' && (
            <>
              <div className="photo-start-head">
                <span className="photo-start-icon"><Camera size={24} /></span>
                <div><h2>Take a picture before you pay</h2><p>See what it is, what it’s likely to sell for, and the most you should pay for it.</p></div>
              </div>
              <PhotoButtons check={check} usage={usage} onUsed={onUsed} needs={FULL_CREDIT} />
              <SavedChecks onOpen={(saved) => { check.openSaved(saved); setCost(saved.asking ?? ''); window.scrollTo(0, 0); }} />
            </>
          )}

          {stage === 'picked' && (
            <PhotoPicked
              check={check}
              usage={usage}
              onUsed={onUsed}
              title={photos.length === 1 ? 'Check this photo?' : 'Check these photos?'}
              text="Say if it’s new or used. You’ll see what it is, what it’s likely to sell for, and the most to pay."
              actions={[['used', 'It’s used, check it'], ['new', 'It’s new, check it']]}
              details={<ItemDetails check={check} />}
            />
          )}

          {stage === 'reading' && <PhotoReading photos={photos} steps={STEPS} />}

          {stage === 'done' && (
            <>
              <div className="photo-start-result">
                <div className="photo-start-shot">{photos[0] && <img src={photos[0].url} alt={answer.item.description} />}</div>
                <div className="photo-start-found">
                  <h2>{answer.item.description}</h2>
                  <button type="button" className="photo-start-again" onClick={() => { check.reset(); setCost(''); }}><RotateCcw size={14} />Check something else</button>
                  <SavedNote check={check} />
                </div>
              </div>
              {check.error && <p className="photo-start-error" role="alert">{check.error}</p>}

              {price ? (
                <>
                  <div className="worth-numbers">
                    <div className="worth-most"><span>Pay no more than</span><strong>{dollars(verdict.most)}</strong></div>
                    <div><span>Likely sells for</span><strong>{price.low === price.high ? dollars(price.low) : `${dollars(price.low)} to ${dollars(price.high)}`}</strong></div>
                  </div>
                  <InCurrency code={answer.currency} />
                  <label className="worth-cost" htmlFor="worth-cost">
                    <span>What are they asking?</span>
                    <span className="worth-money"><b>{moneySign(answer.currency)}</b><input id="worth-cost" type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} onBlur={() => check.setAsking(cost)} /></span>
                  </label>
                  {verdict.tone !== 'none' && <Verdict price={price} cost={cost} verdict={verdict} dollars={dollars} />}
                </>
              ) : (
                <div className="worth-answer maybe"><TriangleAlert size={26} /><div><strong>{answer.noPrice ? 'No price was looked up' : 'Not sure enough to say'}</strong><p>{answer.noPrice ? 'This was only checked to write a listing.' : answer.why}</p></div></div>
              )}
              {(!price || answer.nextPhoto) && !check.full && usage.left + (usage.extra || 0) > 0 && (
                <PhotoButton onFiles={check.add} className={`worth-bought ${price ? 'secondary' : ''}`}><Camera size={18} />{answer.nextPhoto || 'Add another photo'}</PhotoButton>
              )}
              <MoreDetails check={check} usage={usage} />
              <button type="button" className={`consignment-btn worth-bought ${price ? '' : 'secondary'}`} disabled={Boolean(price) && verdict.tone === 'none'} onClick={() => onBought({ answer, photos, cost: cost === '' ? null : Number(cost) })}><ShoppingBag size={18} />I bought it, list it</button>

              {answer.buyChecks.length > 0 && <div className="photo-start-box worth-box"><h3>Before you pay</h3><ul className="photo-start-checks">{answer.buyChecks.map((line) => <li key={line}>{line}</li>)}</ul></div>}
              {price && (
                <div className="photo-start-box worth-box">
                  <h3>Where the price comes from</h3>
                  <PhotoSources answer={answer} sold={soldLikeThis(items, answer.item)} />
                  <p>The most to pay is half the low price, so you at least double your money before fees and shipping.</p>
                </div>
              )}
            </>
          )}
        </section>
        {usage.owner && (stage === 'start' || stage === 'done') && <CheckCosts key={stage} className="worth" latest={stage === 'done' ? usage.cost : null}>{stage === 'done' && photos.length > 0 && <CheaperChecks photos={photos} state={answer.isNew ? 'new' : 'used'} details={check.details} />}</CheckCosts>}
      </div>
    </>
  );
}
