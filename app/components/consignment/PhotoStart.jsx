/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { soldLikeThis } from '../../lib/photoAnswer';
import CheckCosts from './CheckCosts';
import CheaperChecks from './CheaperChecks';
import { ItemDetails, MoreDetails, SavedNote } from './ItemDetails';
import SavedChecks from './SavedChecks';
import { PhotoButton, PhotoButtons, PhotoPicked, PhotoReading, PhotoSources, InCurrency, money } from './PhotoParts';
import { usePhotoCheck } from './usePhotoCheck';

const STEPS = ['Looking at the picture', 'Writing the listing', 'Checking prices'];
const ACTIONS = [['used', 'It’s used, find a price'], ['new', 'It’s new, find a price'], ['priced', 'I have a price, just write it']];

// Top of the Add item page: a photo goes in the listing, and can fill in the
// form below it if they ask for that. asked: photos already in the listing that
// they want read, sent up from the Media section.
export default function PhotoStart({ usage, onUsed, items, price, onFill, onKeep, onPrice, onClear, asked = null }) {
  const check = usePhotoCheck({ onAnswer: onFill, onUsed });
  const { stage, answer, photos } = check;
  const [kept, setKept] = useState(0);
  const one = photos.length === 1;
  const added = photos.filter((photo) => !photo.inListing).length;
  const card = useRef(null);
  const start = useRef(null);
  start.current = () => {
    card.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (stage !== 'reading') check.fresh(asked);
  };
  useEffect(() => { if (asked) start.current(); }, [asked]);
  return (
    <>
      <section ref={card} className="photo-start" aria-live="polite">
        {stage === 'start' && (
          <>
            <div className="photo-start-head">
              <span className="photo-start-icon"><Camera size={24} /></span>
              <div>
                <h2>Start with a photo</h2>
                <p>Take a picture of the item, then choose: have the form filled in for you with a price, or just use the photo.</p>
              </div>
            </div>
            {kept > 0 && <p className="photo-start-kept" role="status"><Check size={18} />{kept === 1 ? 'Photo added' : `${kept} photos added`} to the listing. Fill in the form below.</p>}
            {check.opening && <p role="status">Getting your photo ready…</p>}
            <PhotoButtons check={check} usage={usage} onUsed={onUsed} />
            <SavedChecks folded onOpen={check.openSaved} />
          </>
        )}

        {stage === 'picked' && (
          <PhotoPicked
            check={check}
            usage={usage}
            onUsed={onUsed}
            title={`What do you want to do with ${one ? 'this photo' : 'these photos'}?`}
            text={answer ? 'Reading them together can give a better answer.' : !added ? 'We’ll write the listing, and find a price if you need one.' : 'We’ll write the listing, and find a price if you need one. Or add it to the listing and fill in the form yourself.'}
            actions={ACTIONS}
            details={<ItemDetails check={check} />}
          >
            {!answer && added > 0 && <button type="button" className="consignment-btn secondary" onClick={() => { onKeep(photos); setKept(added); check.reset(); }}><ImagePlus size={18} />Just use the {one ? 'photo' : 'photos'}</button>}
          </PhotoPicked>
        )}

        {stage === 'reading' && <PhotoReading photos={photos} steps={STEPS} />}

        {stage === 'done' && (
          <>
            <div className="photo-start-result">
              <div className="photo-start-shot">{photos[0] && <img src={photos[0].url} alt={answer.item.description} />}</div>
              <div className="photo-start-found">
                <span className="photo-start-tag"><Sparkles size={13} />Filled in from your photo</span>
                <h2>{answer.item.description}</h2>
                <button type="button" className="photo-start-again" onClick={() => { check.reset(); setKept(0); onClear(); }}><RotateCcw size={14} />Start over</button>
                <SavedNote check={check} />
              </div>
            </div>
            {check.error && <p className="photo-start-error" role="alert">{check.error}</p>}
            <div className="photo-start-cols">
              {answer.noPrice ? (
                <div className="photo-start-box">
                  <h3>Price</h3>
                  <p>{price !== '' && Number(price) > 0 ? <>Yours: <b>{money(price, answer.currency)}</b>. We didn’t look one up.</> : 'We didn’t look one up. Put yours in the form below.'}</p>
                  {answer.nextPhoto && !check.full && usage.left + (usage.extra || 0) > 0 && (
                    <PhotoButton onFiles={check.add} className="secondary photo-start-more"><Camera size={17} />{answer.nextPhoto}</PhotoButton>
                  )}
                </div>
              ) : <div className="photo-start-box">
                <h3>{answer.isNew ? 'Price, as new' : 'Price, as used'}</h3>
                {answer.price ? (
                  <div className="photo-start-prices">
                    {[['Sell faster', answer.price.low], ['Suggested', answer.price.middle], ['Aim higher', answer.price.high]].map(([label, amount]) => {
                      const on = price !== '' && Number(price) === amount;
                      return (
                        <button key={label} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => onPrice(amount)}>
                          <span>{label}</span><strong>{money(amount, answer.currency)}</strong>
                        </button>
                      );
                    })}
                  </div>
                ) : <div className="photo-start-unsure"><TriangleAlert size={18} />Not sure enough to suggest a price</div>}
                {answer.price && <InCurrency code={answer.currency} />}
                <PhotoSources answer={answer} sold={soldLikeThis(items, answer.item)} />
                {(!answer.price || answer.nextPhoto) && !check.full && usage.left + (usage.extra || 0) > 0 && (
                  <PhotoButton onFiles={check.add} className="secondary photo-start-more"><Camera size={17} />{answer.nextPhoto || 'Add another photo'}</PhotoButton>
                )}
              </div>}
              {answer.checks.length > 0 && (
                <div className="photo-start-box">
                  <h3>Check these yourself</h3>
                  <ul className="photo-start-checks">{answer.checks.map((line) => <li key={line}>{line}</li>)}</ul>
                </div>
              )}
            </div>
            <MoreDetails check={check} usage={usage} />
            <p className="photo-start-next">{answer.price || Number(price) > 0 ? 'Everything below is filled in. Change anything you like, then save.' : 'The rest is filled in below. Add a price, check it, then save.'}</p>
          </>
        )}
      </section>
      {usage.owner && (stage === 'start' || stage === 'done') && <CheckCosts key={stage} latest={stage === 'done' ? usage.cost : null}>{stage === 'done' && photos.length > 0 && <CheaperChecks photos={photos} state={answer.noPrice ? 'priced' : answer.isNew ? 'new' : 'used'} details={check.details} />}</CheckCosts>}
    </>
  );
}
