/* eslint-disable react/prop-types */
import { Check, RotateCcw } from 'lucide-react';
import { creditsFor, credits } from '../../lib/photoAnswer';

const MOST = 600;

function Box({ id, value, onChange }) {
  return <textarea id={id} className="item-details" rows={3} maxLength={MOST} value={value} onChange={(event) => onChange(event.target.value)} />;
}

// Before a check: anything a photo can't show.
export function ItemDetails({ check }) {
  return (
    <div className="item-details-box">
      <label htmlFor="item-details">What do you know about it? <small>Optional</small></label>
      <p id="item-details-help">Brand, size, age, what it’s made of, any marks, and anything you’ve tested. It helps get the price right.</p>
      <Box id="item-details" value={check.details} onChange={check.setDetails} />
    </div>
  );
}

// After a check: answer what the photos couldn't, and get a better price.
export function MoreDetails({ check, usage }) {
  const { answer, details, photos, state } = check;
  const cost = creditsFor(state);
  if (!photos.length || answer.noPrice || usage.left + (usage.extra || 0) < cost) return null;
  const questions = answer.questions || [];
  return (
    <div className="photo-start-box worth-box">
      <h3>Know more about it?</h3>
      {questions.length > 0 && <><p>These could change the price:</p><ul className="photo-start-checks">{questions.map((line) => <li key={line}>{line}</li>)}</ul></>}
      <label htmlFor="more-details" className="item-details-label">{questions.length ? 'Tell us what you know' : 'Add what you know, like the brand, size or what it’s made of'}</label>
      <Box id="more-details" value={details} onChange={check.setDetails} />
      <button type="button" className="consignment-btn secondary worth-bought" disabled={!check.detailsChanged} onClick={() => check.read(state)}><RotateCcw size={17} /><span>Check again with this{!usage.unlimited && <small className="photo-start-uses">{credits(cost)}</small>}</span></button>
    </div>
  );
}

export function SavedNote({ check }) {
  if (check.kept === 'saving') return <p className="saved-note" role="status">Saving it for later…</p>;
  if (check.kept === 'saved') return <p className="saved-note" role="status"><Check size={16} />Saved. You can open it again any time.</p>;
  if (check.kept === 'no-photos') return <p className="saved-note" role="status">Saved, but the photos didn’t. Keep your own copy.</p>;
  if (check.kept === 'failed') return <p className="saved-note" role="status">This one didn’t save, so use it before you leave this page.</p>;
  return null;
}
