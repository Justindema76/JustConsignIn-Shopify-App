import { useNavigate } from 'react-router';
import Header from './Header';

// Shown instead of a page the store's plan doesn't include.
export default function PlanLocked({ lock, eyebrow = '' }) {
  const navigate = useNavigate();
  return (
    <div className="consignment">
      <Header eyebrow={eyebrow} title={lock.title} onBack={() => navigate('/app')} />
      <div className="consignment-body">
        <section className="consignment-card" style={{ padding: 22, maxWidth: 560 }}>
          <h2 style={{ marginTop: 0 }}>{lock.title} comes with the {lock.plan} plan</h2>
          <p className="consignment-approval-meta">Your current plan doesn't include this page. Change your plan to use it.</p>
          <button type="button" className="consignment-btn" onClick={() => navigate('/app/settings/plans')}>See plans</button>
        </section>
      </div>
    </div>
  );
}
