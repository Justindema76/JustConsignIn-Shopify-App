/* eslint-disable react/prop-types */
import { useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { onStoreTime } from '../store-day.server';
import Header from '../components/consignment/Header';
import { approveBooking, closeBooking, confirmBooking, declineBooking, deleteBooking, listBookings, saveBookingSettings } from '../booking.server';
import { BookingError, DEFAULT_TERMS, niceClock, niceDay } from '../lib/booking.js';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';
import '../styles/consignment-appointments.css';

// People who asked to bring items in. The store sets the time and they get an
// email. At the appointment the store says yes or no to each item and
// approves, which makes them a consignor with those items as drafts.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  return onStoreTime(admin, session.shop, () => listBookings(admin, session.shop));
};

const WORK = {
  confirm: async (admin, shop, form) => {
    const { sent } = await confirmBooking(admin, shop, { id: form.get('id'), day: form.get('day'), clock: form.get('clock'), note: form.get('note') });
    return { warn: !sent, message: sent ? 'They got an email with the time.' : "The time is saved, but the email couldn't be sent. Please call or text them." };
  },
  approve: async (admin, shop, form) => {
    const { added, problem } = await approveBooking(admin, shop, { id: form.get('id'), accepted: form.getAll('accepted') });
    return { warn: Boolean(problem), message: problem || `Approved. ${added === 1 ? '1 item is saved as a draft' : `${added} items are saved as drafts`} under their name.` };
  },
  close: async (admin, shop, form) => {
    await closeBooking(admin, shop, { id: form.get('id') });
    return { message: 'Closed. Nothing was added.' };
  },
  decline: async (admin, shop, form) => {
    const { sent } = await declineBooking(admin, shop, { id: form.get('id'), note: form.get('note') });
    return { warn: !sent, message: sent ? 'Declined. They got an email.' : "Declined, but the email couldn't be sent." };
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

const BADGES = { waiting: ['Waiting for you', 'wait'], booked: ['Time sent', 'good'], approved: ['Approved', 'good'], declined: ['Declined', 'off'], closed: ['Nothing taken', 'off'] };

function Answer({ data }) {
  if (!data?.message) return null;
  return <div className={`jc-appt-note ${data.ok && !data.warn ? 'good' : 'bad'}`} role="status">{data.message}</div>;
}

function Booking({ booking, today }) {
  const fetcher = useFetcher();
  const navigate = useNavigate();
  const busy = fetcher.state !== 'idle';
  const waiting = booking.status === 'waiting';
  const booked = booking.status === 'booked';
  const [yes, setYes] = useState(() => booking.items.map(() => true));
  const [changing, setChanging] = useState(false);
  const [asking, setAsking] = useState('');
  const timing = waiting || (booked && changing);
  const choosing = booked && !changing;
  const [label, tone] = BADGES[booking.status] || BADGES.waiting;
  const notAdded = booking.status === 'approved' && booking.items.some((item) => item.accepted && !item.itemNumber);
  const send = (operation) => fetcher.submit({ id: booking.id, operation }, { method: 'post' });
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div>
          <h3>{booking.firstName} {booking.lastName}</h3>
          <p className="consignment-approval-meta"><a href={`tel:${booking.phone}`}>{booking.phone}</a> · <a href={`mailto:${booking.email}`}>{booking.email}</a></p>
          <p className="consignment-approval-meta">{booking.address}, {booking.city} {booking.postalCode}</p>
          <p className="consignment-approval-meta">If it doesn&apos;t sell: {booking.unsoldPreference}. Agreed to {booking.agreement?.share}%.</p>
        </div>
        <span className={`jc-appt-badge ${tone}`}>{label}</span>
      </div>
      <strong>{booking.visitDay ? `${booking.status === 'booked' ? 'Coming' : 'Appointment was'} ${niceDay(booking.visitDay)} at ${niceClock(booking.visitClock)}` : `Wants ${niceDay(booking.day)}, ${booking.time.toLowerCase()}`}</strong>
      {choosing && <p className="consignment-approval-meta">When they&apos;re here, say yes or no to each item, then approve.</p>}
      <fetcher.Form method="post" className="jc-appt-form" onSubmit={() => setChanging(false)}>
        <input type="hidden" name="id" value={booking.id} />
        {booking.items.map((item, index) => (
          <div className="jc-appt-item" key={`${item.title}-${index}`}>
            {item.photo && <a href={item.photo} target="_blank" rel="noreferrer"><img src={item.photo} alt={item.title} /></a>}
            <div>
              <b>{item.title}</b>
              <small>{[item.kind, item.brand, item.size && `Size ${item.size}`, item.condition].filter(Boolean).join(' · ')}</small>
            </div>
            {choosing && (
              <div className="jc-appt-yn" role="group" aria-label={`Take ${item.title}?`}>
                {yes[index] && <input type="hidden" name="accepted" value={index} />}
                {[true, false].map((choice) => (
                  <button key={String(choice)} type="button" className={yes[index] === choice ? 'on' : ''} aria-pressed={yes[index] === choice} onClick={() => setYes(yes.map((value, at) => (at === index ? choice : value)))}>{choice ? 'Yes' : 'No'}</button>
                ))}
              </div>
            )}
            {booking.status === 'approved' && <small>{item.itemNumber || (item.accepted ? 'Yes' : 'No')}</small>}
          </div>
        ))}
        {timing && (
          <>
            <div className="jc-appt-two">
              <label>Day<input className="consignment-input" type="date" name="day" min={today} defaultValue={booking.visitDay || booking.day} required /></label>
              <label>Time<input className="consignment-input" type="time" name="clock" defaultValue={booking.visitClock || ''} required /></label>
            </div>
            <label>Note to them (if you want)<textarea className="consignment-input" name="note" rows={2} maxLength={500} defaultValue={booking.visitNote || ''} /></label>
            <div className="consignment-approval-actions">
              <button className="consignment-btn primary" type="submit" name="operation" value={asking === 'decline' ? 'decline' : 'confirm'} formNoValidate={asking === 'decline'} disabled={busy}>
                {busy ? 'Sending...' : asking === 'decline' ? 'Send the no thanks email' : 'Email them the time'}
              </button>
              {waiting && <button className="consignment-btn secondary" type="button" onClick={() => setAsking(asking ? '' : 'decline')}>{asking ? 'Go back' : 'Say no thanks'}</button>}
              {!waiting && <button className="consignment-btn secondary" type="button" onClick={() => setChanging(false)}>Cancel</button>}
            </div>
          </>
        )}
        {choosing && (
          <div className="consignment-approval-actions">
            {yes.some(Boolean)
              ? <button className="consignment-btn primary" type="submit" name="operation" value="approve" disabled={busy}>{busy ? 'Saving...' : 'Approve and add to the app'}</button>
              : <button className="consignment-btn primary" type="submit" name="operation" value="close" disabled={busy}>Take nothing and close</button>}
            <button className="consignment-btn secondary" type="button" onClick={() => setChanging(true)}>Change the time</button>
          </div>
        )}
      </fetcher.Form>
      <Answer data={fetcher.data} />
      {!waiting && !booked && (
        <div className="consignment-approval-actions">
          {booking.consignorId && <button className="consignment-btn primary" type="button" onClick={() => navigate(`/app?consignor=${encodeURIComponent(booking.consignorId)}`)}>Open their page</button>}
          {notAdded && <button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => send('approve')}>Add their items</button>}
          {asking === 'remove'
            ? <><button className="consignment-btn secondary" type="button" disabled={busy} onClick={() => send('remove')}>Yes, remove it</button><button className="consignment-btn secondary" type="button" onClick={() => setAsking('')}>Keep it</button></>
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
    return entry.status === 'booked' ? 'Coming up' : 'Done';
  };
  const when = (entry) => `${entry.visitDay || entry.day} ${entry.visitClock || ''}`;
  const groups = ['Waiting for you', 'Coming up', 'Done'].map((title) => ({
    title,
    list: bookings.filter((entry) => group(entry) === title).sort((a, b) => (title === 'Done' ? when(b).localeCompare(when(a)) : when(a).localeCompare(when(b)))),
  })).filter((entry) => entry.list.length);
  return (
    <div className="consignment">
      <Header eyebrow="Consignors" title="Appointments" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        {!emails && <p className="jc-appt-note bad">Emails are not set up, so you would need to call or text people with their time.</p>}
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
