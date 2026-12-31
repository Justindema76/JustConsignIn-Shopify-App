import { useState } from 'react';
import { useFetcher, useLoaderData, useNavigate } from 'react-router';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import { QuestionError, allQuestions, answerQuestion, setQuestionHidden } from '../questions.server';
import '../styles/consignment-global.css';
import '../styles/consignment-approvals.css';

// Every question shoppers asked sellers. Online sellers answer questions on
// their own items from their seller page; the store answers in-store items
// here, can answer any question, and can hide any answer shown publicly.

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'questions');
  if (locked) return { locked };
  return { questions: await allQuestions(admin, session.shop) };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const actionLock = await pageLock(admin, session.shop, 'questions');
  if (actionLock) return lockedReply(actionLock);
  const form = await request.formData();
  try {
    if (form.get('operation') === 'hide' || form.get('operation') === 'unhide') {
      const hidden = form.get('operation') === 'hide';
      await setQuestionHidden(admin, { questionId: form.get('questionId'), hidden }, session.shop);
      return { ok: true, message: hidden ? 'Hidden from the item page.' : 'Shown on the item page again.' };
    }
    const result = await answerQuestion(admin, {
      questionId: form.get('questionId'),
      answer: form.get('answer'),
      showPublic: form.get('showPublic') === 'yes',
      by: 'store',
    }, session.shop);
    return { ok: true, message: result.isPublic ? 'Answer saved and shown on the item page.' : 'Answer saved. Only the buyer sees it.' };
  } catch (error) {
    if (error instanceof QuestionError) return { ok: false, message: error.message };
    console.error('Question answer', error);
    return { ok: false, message: `Could not save: ${error.message}` };
  }
};

function niceDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function Row({ question }) {
  const fetcher = useFetcher();
  const busy = fetcher.state !== 'idle';
  const answered = question.status === 'answered';
  const [editing, setEditing] = useState(!answered);
  const shownPublic = answered && question.isPublic && !question.hidden;
  const badge = !answered
    ? { label: 'Waiting', tone: '#7a4b00', bg: '#fff4d6' }
    : shownPublic
      ? { label: 'On item page', tone: '#14532d', bg: '#dcfce7' }
      : question.isPublic && question.hidden
        ? { label: 'Hidden by you', tone: '#991b1b', bg: '#fee2e2' }
        : { label: 'Private', tone: '#1f2937', bg: '#e5e7eb' };
  return (
    <article className="consignment-card consignment-approval-card">
      <div className="consignment-approval-head">
        <div style={{ display: 'flex', gap: 12, minWidth: 0 }}>
          {question.photo && <img src={question.photo} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />}
          <div style={{ minWidth: 0 }}>
            <h3>{question.title || 'Item'}</h3>
            <p className="consignment-approval-meta">
              {question.ownProduct ? 'Your own product' : question.itemNumber}{question.seller ? ` · ${question.online ? 'Online seller' : 'In-store'} ${question.seller}` : ''} · {niceDate(question.createdAt)}
            </p>
          </div>
        </div>
        <span style={{ fontSize: 13, fontWeight: 700, padding: '4px 10px', borderRadius: 6, color: badge.tone, background: badge.bg }}>
          {badge.label}
        </span>
      </div>
      <p className="consignment-approval-meta"><strong>{question.name || 'A buyer'} asked:</strong> “{question.question}”</p>
      {answered && !editing && (
        <p className="consignment-approval-meta">
          <strong>{question.answeredBy === 'store' ? 'You answered' : 'Seller answered'}:</strong> “{question.answer}”
        </p>
      )}
      {!answered && question.online && (
        <p className="consignment-approval-meta">The seller answers this from their seller page. You can answer it here too.</p>
      )}
      {fetcher.data?.message && (
        <p className="consignment-approval-meta" role="status" style={{ color: fetcher.data.ok ? '#14532d' : '#991b1b' }}>{fetcher.data.message}</p>
      )}
      {editing ? (
        <fetcher.Form method="post" style={{ display: 'grid', gap: 8 }} onSubmit={() => setEditing(false)}>
          <input type="hidden" name="questionId" value={question.id} />
          <textarea className="consignment-input" name="answer" rows={3} maxLength={1000} defaultValue={question.answer} aria-label="Answer" required />
          {question.privateOnly ? (
            <p className="consignment-approval-meta">This is about price or meeting up, so it stays private.</p>
          ) : (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" name="showPublic" value="yes" defaultChecked={question.isPublic} />
              Show on item page (without the buyer's name)
            </label>
          )}
          <div className="consignment-approval-actions">
            <button className="consignment-btn primary" type="submit" disabled={busy}>{answered ? 'Save answer' : 'Send answer'}</button>
            {answered && <button className="consignment-btn secondary" type="button" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </fetcher.Form>
      ) : (
        <div className="consignment-approval-actions">
          <button className="consignment-btn secondary" type="button" onClick={() => setEditing(true)}>Edit answer</button>
          {question.isPublic && (
            <fetcher.Form method="post">
              <input type="hidden" name="questionId" value={question.id} />
              <button className="consignment-btn secondary" type="submit" name="operation" value={question.hidden ? 'unhide' : 'hide'} disabled={busy}>
                {question.hidden ? 'Show on item page' : 'Hide from item page'}
              </button>
            </fetcher.Form>
          )}
          {question.productUrl && <a className="consignment-btn secondary" href={question.productUrl} target="_blank" rel="noreferrer">View item</a>}
        </div>
      )}
    </article>
  );
}

function QuestionsRoutePage() {
  const navigate = useNavigate();
  const { questions } = useLoaderData();
  const waiting = questions.filter((question) => question.status !== 'answered');
  const rest = questions.filter((question) => question.status === 'answered');
  return (
    <div className="consignment">
      <Header eyebrow="Shoppers" title="Questions" onBack={() => navigate('/app')} />
      <div className="consignment-body">
        <p className="consignment-approval-meta" style={{ marginBottom: 14 }}>
          {waiting.length ? `${waiting.length} waiting for an answer.` : 'No questions waiting.'}
          {' '}Messages stay in the store: no emails or phone numbers are shared. You see every question.
        </p>
        {[...waiting, ...rest].map((question) => <Row key={question.id} question={question} />)}
        {!questions.length && <p className="consignment-approval-meta">No questions yet.</p>}
      </div>
    </div>
  );
}

export default function QuestionsRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Shoppers" />;
  return <QuestionsRoutePage />;
}
