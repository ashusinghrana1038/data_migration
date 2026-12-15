import { useState } from 'react';
import { StatusPill } from '../../shared/components/StatusPill';

export function PlatformHealthPage({ health, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);

  const getStatusDetails = (status) => {
    const normalized = typeof status === 'string' ? status.toLowerCase() : '';
    if (normalized === 'ok') return { label: 'Healthy', variant: 'success' };
    if (normalized === 'error') return { label: 'Unavailable', variant: 'error' };
    if (normalized) return { label: status, variant: 'warning' };
    return { label: 'Unknown', variant: 'neutral' };
  };

  const status = getStatusDetails(health?.status);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Platform health</h1>
          <p className="wp-page-subtitle">
            Backend API availability and service metadata.
          </p>
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing...' : 'Refresh health'}
          </button>
        </div>
      </div>

      <section className="wp-card">
        <div className="wp-card-header">
          <div>
            <h2 className="wp-card-title">Backend</h2>
            <p className="wp-card-subtitle">{health?.app || 'API service availability'}</p>
          </div>
          <StatusPill variant={status.variant} dot>{status.label}</StatusPill>
        </div>
        {health ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
            <span>
              <strong>Service:</strong> {health.app || 'Backend API'}
            </span>
            {health.version && (
              <span>
                <strong>Version:</strong> <span className="wp-mono">{health.version}</span>
              </span>
            )}
            <span>
              <strong>Status:</strong> <span className="wp-mono">{health.status || 'unknown'}</span>
            </span>
          </div>
        ) : (
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            Health data unavailable. Refresh to retry.
          </div>
        )}
      </section>
    </div>
  );
}

