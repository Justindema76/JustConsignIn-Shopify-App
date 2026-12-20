/* eslint-disable react/prop-types */
import { ArrowLeft } from 'lucide-react';
import '../../styles/consignment-global.css';
import '../../styles/consignment-header.css';
import '../../styles/jc-brand.css';

// `leading` (e.g. a product photo) sits before the title; `meta` (e.g.
// price and status badges) sits under it. Both are optional.
export default function Header({ eyebrow, title, onBack = null, action = null, leading = null, meta = null }) {
  return (
    <div className="consignment-header">
      <div className="consignment-header-row">
        <div className="consignment-header-main">
          {onBack && (
            <button type="button" className="consignment-back" onClick={onBack} aria-label="Back">
              <ArrowLeft size={18} />
            </button>
          )}
          {leading}
          <div style={{ minWidth: 0 }}>
            {eyebrow && <p className="consignment-eyebrow">{eyebrow}</p>}
            <h1 className="consignment-title">{title}</h1>
            {meta && <div className="consignment-header-meta">{meta}</div>}
          </div>
        </div>
        {action && <div className="consignment-header-action">{action}</div>}
      </div>
    </div>
  );
}
