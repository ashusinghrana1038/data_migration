import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';
import './DashboardPage.css';

export function DashboardPage({
  migrations,
  pendingApprovalsCount,
  backendConnected,
  healthInfo,
  onNavigate,
  onSelectMigration,
  onStartNewMigration,
  onRefresh,
}) {
  const activeStatuses = new Set(['CREATED', 'DISCOVERING', 'PLANNING', 'APPROVED', 'RUNNING', 'VALIDATING']);
  const activeList = migrations.filter((m) => activeStatuses.has(m.lifecycle));
  const completedCount = migrations.filter((m) => m.lifecycle === 'COMPLETED').length;
  const failedCount = migrations.filter((m) => m.lifecycle === 'FAILED').length;
  const runningCount = migrations.filter((m) => m.lifecycle === 'RUNNING' || m.lifecycle === 'VALIDATING').length;
  const attentionList = migrations.filter(
    (m) => m.lifecycle === 'PLANNING' || m.lifecycle === 'FAILED',
  );

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Dashboard</h1>
          
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={onRefresh}
            aria-label="Refresh dashboard"
            title="Refresh dashboard"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          </button>
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={() => onNavigate('approvals')}
          >
            Review approvals
            {pendingApprovalsCount > 0 && (
              <span className="app-sidebar__badge">{pendingApprovalsCount}</span>
            )}
          </button>
          <button
            type="button"
            className="wp-btn wp-btn--primary"
            onClick={onStartNewMigration}
          >
            New migration
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Total migrations</div>
          <div className="wp-kpi-value">{migrations.length}</div>
          <div className="wp-kpi-sub">
            {runningCount} running · {pendingApprovalsCount} awaiting approval · {completedCount} completed
          </div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Active pipeline</div>
          <div className="wp-kpi-value">{activeList.length}</div>
          <div className="wp-kpi-sub">In Discovery, Planning, Running, or Validating</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Needs attention</div>
          <div className="wp-kpi-value">{attentionList.length}</div>
          <div className="wp-kpi-sub">
            {pendingApprovalsCount} awaiting approval · {failedCount} failed
          </div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Backend API</div>
          <div className="wp-kpi-value" style={{ fontSize: '1.25rem' }}>
            {backendConnected ? 'Connected' : 'Offline'}
          </div>
          <div className="wp-kpi-sub">Live status & real-time updates</div>
        </div>
      </div>

      <div className="wp-grid-main-aside">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Active Migrations Table */}
          <section className="wp-card wp-card--flush">
            <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
              <div>
                <h2 className="wp-card-title">Migrations</h2>
                <p className="wp-card-subtitle">
                  Lifecycle: Created → Discovering → Planning → Approved → Running → Validating → Completed / Failed
                </p>
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('migrations')}
              >
                View all
              </button>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Migration</th>
                    <th>Pathway</th>
                    <th>Status</th>
                    <th style={{ minWidth: 140 }}>Progress</th>
                    <th>Step</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {migrations.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                        No migrations found yet. Click <strong>New migration</strong> to create one.
                      </td>
                    </tr>
                  ) : (
                    migrations.slice(0, 6).map((m) => (
                      <tr
                        key={m.id}
                        className="is-clickable"
                        onClick={() => {
                          onSelectMigration(m.id);
                          onNavigate('overview');
                        }}
                      >
                        <td>
                          <button
                            type="button"
                            className="wp-link-btn wp-mono"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectMigration(m.id);
                              onNavigate('overview');
                            }}
                          >
                            {m.shortId}
                          </button>
                          <div style={{ fontSize: '0.78rem', fontWeight: 500 }}>{m.name}</div>
                        </td>
                        <td style={{ fontSize: '0.8rem' }}>{m.pathway}</td>
                        <td>
                          <StatusPill variant={getMigrationStatusVariant(m.status)} dot>
                            {m.status}
                          </StatusPill>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div className="wp-progress" style={{ flex: 1 }}>
                              <div
                                className={`wp-progress-fill ${
                                  m.lifecycle === 'CANCELLED'
                                    ? 'wp-progress-fill--orange'
                                    : m.lifecycle === 'FAILED'
                                      ? 'wp-progress-fill--error'
                                      : m.progress === 100
                                        ? 'wp-progress-fill--success'
                                        : ''
                                }`}
                                style={{ width: `${m.progress}%` }}
                              />
                            </div>
                            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', width: 34 }}>
                              {m.progress}%
                            </span>
                          </div>
                        </td>
                        <td style={{ color: 'var(--color-text-secondary)' }}>{m.uiStep || 1} / 9</td>
                        <td style={{ color: 'var(--color-text-muted)' }}>{m.updated}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

        </div>

        {/* Right Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Needs attention</h2>
            </div>
            <div className="wp-attention-stack">
              {attentionList.length === 0 ? (
                <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                  No pending plan approvals or failed migrations.
                </p>
              ) : (
                attentionList.slice(0, 4).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={
                      m.lifecycle === 'PLANNING'
                        ? `${m.pathway} · Ready for plan review & approval`
                        : m.error_message || 'Execution or validation failed'
                    }
                    className={`wp-attention-item ${
                      m.lifecycle === 'FAILED' ? 'wp-attention-item--error' : 'wp-attention-item--warning'
                    }`}
                    onClick={() => {
                      onSelectMigration(m.id);
                      onNavigate('overview');
                    }}
                  >
                    <div className="wp-attention-item__title">
                      {m.name} · {m.status}
                    </div>
                    <div className="wp-attention-item__desc">
                      {m.lifecycle === 'PLANNING'
                        ? `${m.pathway} · Ready for plan review & approval`
                        : m.error_message || 'Execution or validation failed'}
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Backend health</h2>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('health')}
              >
                Details
              </button>
            </div>
            <div className="wp-plane-list">
              <div className="wp-plane-row">
                <span className="wp-plane-name">
                  <span className={`wp-dot ${backendConnected ? 'wp-dot--success' : 'wp-dot--error'}`} />
                  Backend
                </span>
                <span style={{ color: 'var(--color-text-muted)', fontSize: '0.78rem' }}>
                  {backendConnected
                    ? healthInfo?.app
                      ? `${healthInfo.app}${healthInfo.version ? ` v${healthInfo.version}` : ''}`
                      : 'Healthy'
                    : 'Unreachable'}
                </span>
              </div>
            </div>
          </section>

          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Recent activity</h2>
            </div>
            <div className="wp-activity-list">
              {migrations.slice(0, 5).map((m) => (
                <div key={m.id} className="wp-activity-item">
                  <span
                    className={`wp-dot wp-dot--${
                      m.lifecycle === 'FAILED'
                        ? 'error'
                        : m.lifecycle === 'COMPLETED'
                          ? 'success'
                          : m.lifecycle === 'PLANNING'
                            ? 'warning'
                            : 'info'
                    }`}
                  />
                  <div>
                    <div className="wp-activity-title">
                      {m.name} ({m.status})
                    </div>
                    <div className="wp-activity-meta">
                      {m.pathway} · {m.updated}
                    </div>
                  </div>
                </div>
              ))}
              {migrations.length === 0 && (
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                  No activity recorded yet.
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
