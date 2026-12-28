/* eslint-disable react/prop-types */
import { Camera, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { soldLikeThis } from '../../lib/photoAnswer';
import { PhotoButton, PhotoButtons, PhotoReading, PhotoSources, dollars } from './PhotoParts';
import { usePhotoCheck } from './usePhotoCheck';

const STEPS = ['Looking at the picture', 'Writing the listing', 'Checking prices'];

// Top of the Add item page: a photo fills in the form below it.
export default function PhotoStart({ usage, onUsed, items, price, onFill, onPrice, onClear }) {
  const check = usePhotoCheck({ onAnswer: onFill, onUsed });
  const { stage, answer, photos } = check;
  return (
    <section className="photo-start" aria-live="polite">
      {stage === 'start' && (
        <>
          <div className="photo-start-head">
            <span className="photo-start-icon"><Camera size={24} /></span>
            <div>
              <h2>Start with a photo</h2>
              <p>Take a picture of the item. The form fills itself in and a price is suggested. Nothing is saved until you check it.</p>
            </div>
          </div>
          <PhotoButtons check={check} usage={usage} onUsed={onUsed} />
        </>
      )}

      {stage === 'reading' && <PhotoReading photos={photos} steps={STEPS} />}

      {stage === 'done' && (
        <>
          <div className="photo-start-result">
            <div className="photo-start-shot"><img src={photos[0].url} alt={answer.item.description} /></div>
            <div className="photo-start-found">
              <span className="photo-start-tag"><Sparkles size={13} />Filled in from your photo</span>
              <h2>{answer.item.description}</h2>
              <button type="button" className="photo-start-again" onClick={() => { check.reset(); onClear(); }}><RotateCcw size={14} />Start over</button>
            </div>
          </div>
          {check.error && <p className="photo-start-error" role="alert">{check.error}</p>}
          <div className="photo-start-cols">
            <div className="photo-start-box">
              <h3>Price</h3>
              {answer.price ? (
                <div className="photo-start-prices">
                  {[['Sell faster', answer.price.low], ['Suggested', answer.price.middle], ['Aim higher', answer.price.high]].map(([label, amount]) => {
                    const on = price !== '' && Number(price) === amount;
                    return (
                      <button key={label} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => onPrice(amount)}>
                        <span>{label}</span><strong>{dollars(amount)}</strong>
                      </button>
                    );
                  })}
                </div>
              ) : <div className="photo-start-unsure"><TriangleAlert size={18} />Not sure enough to suggest a price</div>}
              <PhotoSources answer={answer} sold={soldLikeThis(items, answer.item)} />
              {(!answer.price || answer.nextPhoto) && !check.full && usage.left + (usage.extra || 0) > 0 && (
                <PhotoButton onFiles={check.add} className="secondary photo-start-more"><Camera size={17} />{answer.nextPhoto || 'Add another photo'}</PhotoButton>
              )}
            </div>
            {answer.checks.length > 0 && (
              <div className="photo-start-box">
                <h3>Check these yourself</h3>
                <ul className="photo-start-checks">{answer.checks.map((line) => <li key={line}>{line}</li>)}</ul>
              </div>
            )}
          </div>
          <p className="photo-start-next">{answer.price ? 'Everything below is filled in. Change anything you like, then save.' : 'The rest is filled in below. Add a price, check it, then save.'}</p>
        </>
      )}
    </section>
  );
}
