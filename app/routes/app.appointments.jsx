/* eslint-disable react/prop-types */
import { useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { onStoreTime } from '../store-day.server';
import Header from '../components/consignment/Header';
import { addBookingItems, approveBooking, declineBooking, deleteBooking, listBookings, saveBookingSettings } from '../booking.server';
import { BookingError, DEFAULT_TERMS, niceClock, niceDay } from '../lib/booking.js';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';
import '../styles/consignment-appointments.css';

// People who asked to bring items in. The store says yes or no to each item
// and sets the time; they get an email with a private link to sign up, which
// makes them a consignor with their items as drafts.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  return onStoreTime(admin, session.shop, () => listBookings(admin, session.shop));
};

const WORK = {
  approve: async (admin, shop, form) => {
    const { sent, url } = await approveBooking(admin, shop, {
      id: form.get('id'), accepted: form.getAll('accepted'), day: form.get('day'), clock: form.get('clock'), note: form.get('note'),
    });
    return { url, warn: !sent, message: sent ? 'Approved. The email with the sign-up form is sent.' : "Approved, but the email couldn't be sent. Copy the link and send it to them yourself." };
  },
  decline: async (admin, shop, form) => {
    const { sent } = await declineBooking(admin, shop, { id: form.get('id'), note: form.get('note') });
    return { warn: !sent, message: sent ? 'Declined. They got an email.' : "Declined, but the email couldn't be sent." };
  },
  addItems: async (admin, shop, form) => {
    const { added } = await addBookingItems(admin, shop, form.get('id'));
    return { message: `${added} item${added === 1 ? '' : 's'} added as drafts.` };
  },
  remove: async (admin, shop, form) => {
    await deleteBooking(admin, shop, form.get('id'));
    return { message: 'Removed.' };
  },
  settings: async (admin, shop, form) => {
    await saveBookingSettings(admin, { open: form.get('open') === 'yes', share: form.get('share'), kinds: form.getAll('kinds'), terms: form.get('terms') });
    return { message: 'Saved.' };
  },
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const work = WORK[form.get('operation')];
  if (!work) return { ok: false, message: 'Nothing to do.' };
  try {
    return { ok: true, ...(await onStoreTime(admin, session.shop, () => work(admin, session.shop, form))) };
  } catch (error) {
    if (error instanceof BookingError) return { ok: false, message: error.message };
    console.error('Appointments', error);
    return { ok: false, message: 'Could not save. Please try again.' };
  }
};

const BADGES = { waiting: ['Waiting for you', 'wait'], approved: ['Waiting for them to sign up', 'wait'], signed: ['Signed up', 'good'], declined: ['Declined', 'off'] };

function Answer({ data }) {
  const [copied, setCopied] = useState(false);
  if (!data?.message) return null;
  return (
    <div className={`jc-appt-note ${data.ok && !data.warn ? 'good' : 'bad'}`} role="status">
      {data.message}
      {data.url && (
        <button type="button" className="consignment-btn secondary" onClick={() => navigator.clipboard.writeText(data.url).then(() => setCopied(true), () => window.prompt('Copy this link', data.url))}>
          {copied ? 'Copied' : 'Copy their sign-up link'}
        </button>
      )}
    </div>
  );
}

function Booking({ booking, today }) {
  const fetcher = useFetcher();
  const navigate = useNavigate();
  const busy = fetcher.state !== 'idle';
  const waiting = booking.status === 'waiting';
  const [yes, setYes] = useState(() => booking.items.map((item) => waiting || item.accepted === true));
  const [changing, setChanging] = useState(false);
  const [asking, setAsking] = useState('');
  const deciding = waiting || (booking.status === 'approved' && changing);
  const [label, tone] = BADGES[booking.status] || BADGES.waiting;
  const notAdded = booking.status === 'signed' && booking.items.some((item) => item.accepted && !item.itemNumber);
  const send = (values) => fetcher.submit({ id: booking.id, ...values }, { method: 'post' });
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div>
          <h3>{booking.firstName} {booking.lastName}</h3>
          <p className="consignment-approval-meta"><a href={`tel:${booking.phone}`}>{booking.phone}</a> · <a href={`mailto:${booking.email}`}>{booking.email}</a></p>
          <p className="consignment-approval-meta">{booking.address}, {booking.city} {booking.postalCode}</p>
        </div>
        <span className={`jc-appt-badge ${tone}`}>{label}</span>
      </div>
      <strong>{booking.visitDay ? `Coming ${niceDay(booking.visitDay)} at ${niceClock(booking.visitClock)}` : `Wants ${niceDay(booking.day)}, ${booking.time.toLowerCase()}`}</strong>
      <fetcher.Form method="post" className="jc-appt-form" onSubmit={() => setChanging(false)}>
        <input type="hidden" name="id" value={booking.id} />
        {booking.items.map((item, index) => (
          <div className="jc-appt-item" key={`${item.title}-${index}`}>
            {item.photo && <a href={item.photo} target="_blank" rel="noreferrer"><img src={item.photo} alt={item.title} /></a>}
            <div>
              <b>{item.title}</b>
              <small>{[item.kind, item.brand, item.size && `Size ${item.size}`, item.condition].filter(Boolean).join(' · ')}</small>
            </div>
            {deciding ? (
              <div className="jc-appt-yn" role="group" aria-label={`Take ${item.title}?`}>
                {yes[index] && <input type="hidden" name="accepted" value={index} />}
                {[true, false].map((choice) => (
                  <button key={String(choice)} type="button" className={yes[index] === choice ? 'on' : ''} aria-pressed={yes[index] === choice} onClick={() => setYes(yes.map((value, at) => (at === index ? choice : value)))}>{choice ? 'Yes' : 'No'}</button>
                ))}
              </div>
            ) : booking.status !== 'declined' && <small>{item.itemNumber || (item.accepted ? 'Yes' : 'No')}</small>}
          </div>
        ))}
        {deciding && (
          <>
            <div className="jc-appt-two">
              <label>Day<input className="consignment-input" type="date" name="day" min={today} defaultValue={booking.visitDay || booking.day} required /></label>
              <label>Time<input className="consignment-input" type="time" name="clock" defaultValue={booking.visitClock || ''} required /></label>
            </div>
            <label>Note to them (if you want)<textarea className="consignment-input" name="note" rows={2} maxLength={500} defaultValue={booking.visitNote || ''} /></label>
            <div className="consignment-approval-actions">
              <button className="consignment-btn primary" type="submit" name="operation" value={asking === 'decline' ? 'decline' : 'approve'} formNoValidate={asking === 'decline'} disabled={busy}>
                {busy ? 'Sending...' : asking === 'decline' ? 'Send the no thanks email' : waiting ? 'Approve and send the sign-up form' : 'Save and send a new email'}
              </button>
              {waiting && <button className="consignment-btn secondary" type="button" onClick={() => setAsking(asking ? '' : 'decline')}>{asking ? 'Go back' : 'Say no thanks'}</button>}
              {!waiting && <button className="consignment-btn secondary" type="button" onClick={() => setChanging(false)}>Cancel</button>}
            </div>
          </>
        )}
      </fetcher.Form>
      <Answer data={fetcher.data} />
      {!deciding && (
        <div className="consignment-approval-actions">
          {booking.status === 'approved' && <button className="consignment-btn secondary" type="button" onClick={() => setChanging(true)}>Change the time or send again</button>}
          {booking.status === 'signed' && <button className="consignment-btn primary" type="button" onClick={() => navigate(`/app?consignor=${encodeURIComponent(booking.consignorId)}`)}>Open their page</button>}
          {notAdded && <button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => send({ operation: 'addItems' })}>Add their items</button>}
          {asking === 'remove'
            ? <><button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => send({ operation: 'remove' })}>Yes, remove it</button><button className="consignment-btn secondary" type="button" onClick={() => setAsking('')}>Keep it</button></>
            : <button className="consignment-btn secondary" type="button" onClick={() => setAsking('remove')}>Remove from this list</button>}
        </div>
      )}
    </article>
  );
}

function BookingSettings({ settings, categories, bookUrl }) {
  const fetcher = useFetcher();
  return (
    <details className="consignment-card consignment-approval-card">
      <summary><strong>Booking settings</strong> · {settings.open ? `On, consignors get ${settings.share}%` : 'Off'}</summary>
      <fetcher.Form method="post" className="jc-appt-form">
        <label className="jc-appt-check"><input type="checkbox" name="open" value="yes" defaultChecked={settings.open} /> Let people book on your store</label>
        <p className="consignment-approval-meta">Your booking page: <a href={bookUrl} target="_blank" rel="noreferrer">{bookUrl}</a></p>
        <label>What new consignors get (%)<input className="consignment-input" type="number" name="share" min={1} max={100} defaultValue={settings.share} required /></label>
        <fieldset>
          <legend>Kinds you take (none ticked means all)</legend>
          {categories.map((name) => <label className="jc-appt-check" key={name}><input type="checkbox" name="kinds" value={name} defaultChecked={settings.kinds.includes(name)} /> {name}</label>)}
        </fieldset>
        <label>Consignment terms they agree to<textarea className="consignment-input" name="terms" rows={12} maxLength={8000} defaultValue={settings.terms || DEFAULT_TERMS} /></label>
        <p className="consignment-approval-meta">{'{share}'} and {'{storeKeeps}'} fill in the percentages for you.</p>
        <button className="consignment-btn primary" type="submit" name="operation" value="settings" disabled={fetcher.state !== 'idle'}>Save</button>
      </fetcher.Form>
      <Answer data={fetcher.data} />
    </details>
  );
}

export default function Appointments() {
  const navigate = useNavigate();
  const { bookings, settings, categories, bookUrl, emails, today } = useLoaderData();
  const group = (entry) => {
    if (entry.status === 'waiting') return 'Waiting for you';
    return entry.status !== 'declined' && entry.visitDay >= today ? 'Coming up' : 'Past';
  };
  const when = (entry) => `${entry.visitDay || entry.day} ${entry.visitClock || ''}`;
  const groups = ['Waiting for you', 'Coming up', 'Past'].map((title) => ({
    title,
    list: bookings.filter((entry) => group(entry) === title).sort((a, b) => (title === 'Past' ? when(b).localeCompare(when(a)) : when(a).localeCompare(when(b)))),
  })).filter((entry) => entry.list.length);
  return (
    <div className="consignment">
      <Header eyebrow="Consignors" title="Appointments" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        {!emails && <p className="jc-appt-note bad">Emails are not set up, so you would need to send the sign-up link yourself.</p>}
        {groups.flatMap(({ title, list }) => [
          <h2 className="jc-appt-title" key={title}>{title}</h2>,
          ...list.map((booking) => <Booking key={booking.id} booking={booking} today={today} />),
        ])}
        {!bookings.length && <p className="consignment-approval-meta" style={{ marginBottom: 14 }}>No appointments yet.</p>}
        <BookingSettings settings={settings} categories={categories} bookUrl={bookUrl} />
      </div>
    </div>
  );
}
