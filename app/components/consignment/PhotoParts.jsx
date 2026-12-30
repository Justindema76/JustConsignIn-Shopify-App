/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ExternalLink, ImagePlus, Sparkles, TriangleAlert } from 'lucide-react';
import { WRITE_CREDIT, creditCount, credits, creditsFor } from '../../lib/photoAnswer';
import BuyCredits from './BuyCredits';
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

const creditsLeft = (usage) => usage.left + (usage.extra || 0);

function notEnough(usage, needs) {
  const left = creditsLeft(usage);
  if (left > 0) return `This takes ${credits(needs)} and you have ${creditCount(left)} left. Your free ones start over on the 1st.`;
  return `You’ve used all ${usage.limit} free credits this month. They start over on the 1st.`;
}

// needs: the least a photo can cost on this page.
export function PhotoButtons({ check, usage, onUsed, needs = WRITE_CREDIT }) {
  const extra = usage.extra || 0;
  const none = creditsLeft(usage) < needs;
  return (
    <>
      {check.error && <p className="photo-start-error" role="alert">{check.error}</p>}
      {none ? (
        <p className="photo-start-left">{notEnough(usage, needs)}</p>
      ) : (
        <>
          <div className="photo-start-buttons">
            <PhotoButton camera onFiles={check.fresh}><Camera size={18} />Take a photo</PhotoButton>
            <PhotoButton multiple onFiles={check.fresh} className="secondary"><ImagePlus size={18} />Choose photos</PhotoButton>
          </div>
          <p className="photo-start-left">{usage.unlimited ? 'No monthly limit on your store.' : `${creditCount(usage.left)} of ${usage.limit} free credits left this month${extra ? `, plus ${creditCount(extra)} you bought` : ''}.`} Up to 4 photos picked together count as one.</p>
        </>
      )}
      {usage.canBuy && <BuyCredits open={none} onBought={onUsed} />}
    </>
  );
}

// The photo is in, and nothing has been read yet. They choose what happens.
// actions: [what they're saying about it, the button for that].
export function PhotoPicked({ check, usage, onUsed, title, text, actions, details = null, children }) {
  const { photos, error } = check;
  const left = creditsLeft(usage);
  const needs = Math.min(...actions.map(([state]) => creditsFor(state)));
  const none = left < needs;
  return (
    <>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="photo-start-picked">
        {photos.map((photo, i) => <img key={photo.url} src={photo.url} alt={`Number ${i + 1} you picked`} />)}
      </div>
      {!none && details}
      {error && <p className="photo-start-error" role="alert">{error}</p>}
      <div className="photo-start-buttons">
        {!none && actions.map(([state, label]) => <button key={state} type="button" className="consignment-btn" disabled={left < creditsFor(state)} onClick={() => check.read(state)}><Sparkles size={18} /><span>{label}{!usage.unlimited && <small className="photo-start-uses">{credits(creditsFor(state))}</small>}</span></button>)}
        {children}
        {!check.full && <PhotoButton multiple onFiles={check.add} className="secondary"><ImagePlus size={18} />Add another photo</PhotoButton>}
      </div>
      <p className="photo-start-left">
        {none ? notEnough(usage, needs) : !usage.unlimited && `You have ${credits(left)} left.`}
        <button type="button" className="photo-start-again" onClick={check.cancel}>{check.answer || photos.every((photo) => photo.inListing) ? 'Never mind' : 'Remove and start over'}</button>
      </p>
      {left < Math.max(...actions.map(([state]) => creditsFor(state))) && usage.canBuy && <BuyCredits open onBought={onUsed} />}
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

function PriceList({ found, answer }) {
  return (
    <ul className="photo-start-seen">
      {found.map((entry) => (
        <li key={`${entry.url}${entry.amount}`}>
          <a href={entry.url} target="_blank" rel="noopener noreferrer">
            <span>{entry.site} {entry.sold ? 'sold' : answer.isNew ? 'new' : 'asking'}</span><b>{entry.local ? `${entry.converted ? 'about ' : ''}${money(entry.local, answer.currency)}` : `${entry.currency} ${entry.amount.toFixed(2)}`}</b><ExternalLink size={12} aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function PhotoSources({ answer, sold }) {
  const same = answer.found.filter((entry) => entry.same);
  const similar = answer.found.filter((entry) => !entry.same);
  return (
    <>
      {answer.price && !same.length && similar.length > 0 && (
        <div className="photo-start-unsure photo-start-lookalike"><TriangleAlert size={18} /><span>We couldn’t find this exact item for sale. The price comes from similar ones, so check it before you use it.</span></div>
      )}
      <p>{answer.why}</p>
      {same.length > 0 && <><h4>Same item</h4><PriceList found={same} answer={answer} /></>}
      {similar.length > 0 && <><h4>Similar, not the same</h4><PriceList found={similar} answer={answer} /></>}
      {!answer.found.length && answer.price && <p><b>No matching prices were found online,</b> so this is a rough guess.</p>}
      {answer.found.some((entry) => entry.converted) && <p className="photo-start-currency">“About” means the listing was in another currency, changed to {answer.currency} at the latest rate.</p>}
      <p className="photo-start-own"><b>Sold in your store:</b> {sold ? `${sold.count} like this, ${sold.low === sold.high ? money(sold.low, answer.currency) : `${money(sold.low, answer.currency)} to ${money(sold.high, answer.currency)}`}` : 'none like this yet'}</p>
    </>
  );
}
