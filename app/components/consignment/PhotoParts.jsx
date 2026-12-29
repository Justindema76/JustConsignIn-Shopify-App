/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ExternalLink, ImagePlus, Sparkles } from 'lucide-react';
import BuyChecks from './BuyChecks';
import './photo-start.css';

// $27, not $27.00, with the sign the store's own currency uses.
export function money(amount, currency = 'USD') {
  const cents = Number(amount) % 1 ? 2 : 0;
  return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: cents, maximumFractionDigits: cents }).format(amount);
}
export const moneySign = (currency) => money(0, currency).replace(/[\d\s]/g, '');

// A plain "$" could be anyone's dollars, so say whose.
export function InCurrency({ code }) {
  return code ? <p className="photo-start-currency">Prices are in <b>{code}</b>, your store’s currency.</p> : null;
}

export function PhotoButton({ onFiles, camera = false, multiple = false, className = '', children }) {
  const input = useRef(null);
  return (
    <>
      <button type="button" className={`consignment-btn ${className}`} onClick={() => input.current?.click()}>{children}</button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        multiple={multiple}
        {...(camera ? { capture: 'environment' } : {})}
        onChange={(event) => { onFiles([...event.target.files]); event.target.value = ''; }}
      />
    </>
  );
}

export function PhotoButtons({ check, usage, onUsed }) {
  const extra = usage.extra || 0;
  const none = usage.left + extra <= 0;
  return (
    <>
      {check.error && <p className="photo-start-error" role="alert">{check.error}</p>}
      {none ? (
        <p className="photo-start-left">You’ve used all {usage.limit} free photo checks this month. They start over on the 1st.</p>
      ) : (
        <>
          <div className="photo-start-buttons">
            <PhotoButton camera onFiles={check.fresh}><Camera size={18} />Take a photo</PhotoButton>
            <PhotoButton multiple onFiles={check.fresh} className="secondary"><ImagePlus size={18} />Choose photos</PhotoButton>
          </div>
          <p className="photo-start-left">{usage.unlimited ? 'No monthly limit on your store.' : `${usage.left} of ${usage.limit} free photo checks left this month${extra ? `, plus ${extra} you bought` : ''}.`} Up to 4 photos picked together count as one.</p>
        </>
      )}
      {usage.canBuy && <BuyChecks open={none} onBought={onUsed} />}
    </>
  );
}

// The photo is in, and nothing has been read yet. They choose what happens.
// actions: the button for a used one, then the button for a new one.
export function PhotoPicked({ check, usage, onUsed, title, text, actions, children }) {
  const { photos, error } = check;
  const none = usage.left + (usage.extra || 0) <= 0;
  return (
    <>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="photo-start-picked">
        {photos.map((photo, i) => <img key={photo.url} src={photo.url} alt={`Number ${i + 1} you picked`} />)}
      </div>
      {error && <p className="photo-start-error" role="alert">{error}</p>}
      <div className="photo-start-buttons">
        {!none && actions.map((label, i) => <button key={label} type="button" className="consignment-btn" onClick={() => check.read(i === 1)}><Sparkles size={18} />{label}</button>)}
        {children}
        {!check.full && <PhotoButton multiple onFiles={check.add} className="secondary"><ImagePlus size={18} />Add another photo</PhotoButton>}
      </div>
      <p className="photo-start-left">
        {none ? `You’ve used all ${usage.limit} free photo checks this month. They start over on the 1st.` : !usage.unlimited && 'This uses 1 photo check.'}
        <button type="button" className="photo-start-again" onClick={check.cancel}>{check.answer || photos.every((photo) => photo.inListing) ? 'Never mind' : 'Remove and start over'}</button>
      </p>
      {none && usage.canBuy && <BuyChecks open onBought={onUsed} />}
    </>
  );
}

// The steps move on a clock; the last one stays until the answer is here.
export function PhotoReading({ photos, steps }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = [setTimeout(() => setStep(1), 5000), setTimeout(() => setStep(2), 12000)];
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <div className="photo-start-row" role="status">
      <div className="photo-start-shot is-scanning"><img src={photos[photos.length - 1]?.url} alt="" /></div>
      <div>
        <ol className="photo-start-steps">
          {steps.map((label, i) => (
            <li key={label} className={i < step ? 'done' : i === step ? 'now' : ''}><span>{i < step ? <Check size={14} /> : null}</span>{label}</li>
          ))}
        </ol>
        <p>This can take up to a minute.</p>
      </div>
    </div>
  );
}

export function PhotoSources({ answer, sold }) {
  return (
    <>
      <p>{answer.why}</p>
      {answer.found.length > 0 ? (
        <ul className="photo-start-seen">
          {answer.found.map((entry) => (
            <li key={`${entry.url}${entry.amount}`}>
              <a href={entry.url} target="_blank" rel="noopener noreferrer">
                <span>{entry.site} {entry.sold ? 'sold' : answer.isNew ? 'new' : 'asking'}</span><b>{entry.local ? `${entry.converted ? 'about ' : ''}${money(entry.local, answer.currency)}` : `${entry.currency} ${entry.amount.toFixed(2)}`}</b><ExternalLink size={12} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      ) : answer.price && <p><b>No matching prices were found online,</b> so this is a rough guess.</p>}
      {answer.found.some((entry) => entry.converted) && <p className="photo-start-currency">“About” means the listing was in another currency, changed to {answer.currency} at the latest rate.</p>}
      <p className="photo-start-own"><b>Sold in your store:</b> {sold ? `${sold.count} like this, ${sold.low === sold.high ? money(sold.low, answer.currency) : `${money(sold.low, answer.currency)} to ${money(sold.high, answer.currency)}`}` : 'none like this yet'}</p>
    </>
  );
}
