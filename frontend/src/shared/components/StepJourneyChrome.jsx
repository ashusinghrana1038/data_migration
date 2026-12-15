import { useState } from 'react';

export function StepGuideBanner({ stepLabel, prerequisites, nextAction, children }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="wp-card"
      style={{
        padding: '10px 16px',
        marginBottom: 14,
        background: '#f8fafc',
        border: '1px solid var(--color-border-light)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
          <strong style={{ color: 'var(--color-text-primary)' }}>{stepLabel}</strong>
          {prerequisites ? ` · Prerequisites: ${prerequisites}` : ''}
        </div>
        <button
          type="button"
          className="wp-btn wp-btn--secondary wp-btn--sm"
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? 'Hide guide' : 'How this step works'}
        </button>
      </div>
      {open && (
        <div
          style={{
            marginTop: 10,
            paddingTop: 10,
            borderTop: '1px solid var(--color-border-light)',
            fontSize: '0.8rem',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {prerequisites && (
            <div>
              <strong>Prerequisites:</strong> {prerequisites}
            </div>
          )}
          {nextAction && (
            <div>
              <strong>Next action:</strong> {nextAction}
            </div>
          )}
          {children}
        </div>
      )}
    </div>
  );
}

export function JourneyFooter({ prev, currentLabel, next, onNavigate }) {
  return (
    <div
      className="wp-card"
      style={{
        marginTop: 20,
        padding: '12px 18px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        background: '#f8fafc',
      }}
    >
      <div>
        {prev ? (
          <button
            type="button"
            className="wp-btn wp-btn--secondary wp-btn--sm"
            onClick={() => onNavigate(prev.id)}
          >
            ← {prev.label}
          </button>
        ) : (
          <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>Start of journey</span>
        )}
      </div>
      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
        {currentLabel}
      </div>
      <div>
        {next ? (
          <button
            type="button"
            className="wp-btn wp-btn--primary wp-btn--sm"
            onClick={() => onNavigate(next.id)}
          >
            {next.label} →
          </button>
        ) : (
          <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>End of journey</span>
        )}
      </div>
    </div>
  );
}
