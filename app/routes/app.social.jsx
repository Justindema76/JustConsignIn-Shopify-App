import { useEffect } from 'react';
import { Tag } from 'lucide-react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import { authenticate } from '../shopify.server';
import { lockedReply, pageLock } from '../plan-gate.server';
import PlanLocked from '../components/consignment/PlanLocked';
import Header from '../components/consignment/Header';
import SocialConnectionCard from '../components/social/SocialConnectionCard';
import {
  bufferConfiguration,
  bufferConnectUrl,
  deleteBufferConnection,
  getBufferConnectionSummary,
} from '../services/buffer.server';
import '../styles/consignment-global.css';
import '../styles/consignment-forms.css';
import '../styles/social-media.css';

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const locked = await pageLock(admin, session.shop, 'social');
  if (locked) return { locked };
  const configuration = bufferConfiguration();
  const connection = await getBufferConnectionSummary(session.shop);

  return {
    connection,
    bufferConfigured: configuration.configured,
    bufferConnectUrl: configuration.configured ? bufferConnectUrl(session.shop) : '',
    bufferRedirectUri: configuration.redirectUri,
  };
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const actionLock = await pageLock(admin, session.shop, 'social');
  if (actionLock) return lockedReply(actionLock);
  const formData = await request.formData();
  const intent = formData.get('intent');

  if (intent === 'disconnect-buffer') {
    await deleteBufferConnection(session.shop);
    return { ok: true };
  }

  return { ok: false };
};

function SocialMediaRoutePage() {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const {
    connection,
    bufferConfigured,
    bufferConnectUrl: connectHref,
    bufferRedirectUri,
  } = useLoaderData();

  // The Buffer login finishes in a separate browser window. Reload the
  // connection status when the merchant comes back to this page.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && revalidator.state === 'idle') {
        revalidator.revalidate();
      }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [revalidator]);

  return (
    <div className="consignment">
      <Header
        eyebrow="Marketing"
        title="Social Media"
        onBack={() => navigate('/app')}
      />

      <div className="consignment-body">
        <div className="social-media-shell">
          <section className="consignment-form-section">
            <div className="consignment-form-section-head">
              <span className="consignment-form-section-marker" aria-hidden="true" />
              <Tag size={18} aria-hidden="true" />
              <div>
                <h2>Post from your consignment inventory</h2>
                <p>
                  Connect a social publishing account once, then use saved item and Shopify product data to build posts without re-entering everything.
                </p>
              </div>
            </div>
          </section>

          <SocialConnectionCard
            configured={bufferConfigured}
            connection={connection}
            connectHref={connectHref}
            redirectUri={bufferRedirectUri}
          />
        </div>
      </div>
    </div>
  );
}

export default function SocialMediaRoute() {
  const data = useLoaderData();
  if (data?.locked) return <PlanLocked lock={data.locked} eyebrow="Your store" />;
  return <SocialMediaRoutePage />;
}
