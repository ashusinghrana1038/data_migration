import { useCallback, useEffect, useMemo, useState } from 'react';
import { MIGRATION_STAGES } from '../../constants/migrationStages';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { mapBackendMigrationToUi } from '../../utils/migrationMapper';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function MigrationOverviewPage({ migration, onNavigate, onRefresh }) {
  const [freshMigration, setFreshMigration] = useState(null);
  const [statusData, setStatusData] = useState(null);
  const [compatList, setCompatList] = useState([]);
  const [partitions, setPartitions] = useState([]);
  const [validations, setValidations] = useState([]);
  const [plan, setPlan] = useState(null);
  const [report, setReport] = useState(null);
  const [logs, setLogs] = useState([]);
  const [expandedLogIds, setExpandedLogIds] = useState({});
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;

  const loadAllDetails = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [mig, st, compat, parts, vals, pl, lg, rpt] = await Promise.all([
        migrationApi.getMigration(migrationId, { skipLoader: true }).catch(() => null),
        migrationApi.getMigrationStatus(migrationId).catch(() => null),
        migrationApi.getCompatibility(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.listPartitions(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getValidationResults(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getLatestPlan(migrationId, { skipLoader: true }).catch(() => null),
        migrationApi.getExecutionLogs(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getMigrationReport(migrationId, { skipLoader: true }).catch(() => null),
      ]);
      if (mig) setFreshMigration(mapBackendMigrationToUi(mig));
      setStatusData(st);
      setCompatList(Array.isArray(compat) ? compat : []);
      setPartitions(Array.isArray(parts) ? parts : []);
      setValidations(Array.isArray(vals) ? vals : []);
      setPlan(pl);
      setLogs(Array.isArray(lg) ? lg : []);
      setReport(rpt);
    } catch {
      // ignore background fetch errors
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadAllDetails();
    }, 0);
    return () => clearTimeout(id);
  }, [loadAllDetails]);

  const active = freshMigration && freshMigration.id === migration?.id ? freshMigration : migration;

  const targetBySourceFqn = useMemo(() => {
    const map = new Map();
    compatList.forEach((c) => {
      if (c.source_fqn && c.target_fqn) {
        map.set(c.source_fqn, c.target_fqn);
      }
    });
    return map;
  }, [compatList]);

  if (!active) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
          <p className="wp-card-subtitle" style={{ marginBottom: 12 }}>
            Create a new migration or select one from the Migrations list.
          </p>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('configure', { mode: 'new' })}>
            New migration
          </button>
        </section>
      </div>
    );
  }

  const partSummary = statusData?.partition_summary || {};
  const totalParts = partitions.length || Object.values(partSummary).reduce((a, b) => a + b, 0);
  const loadedParts =
    partitions.length > 0
      ? partitions.filter((p) => p.status === 'LOADED').length
      : partSummary.LOADED || 0;
  const failedParts =
    partitions.length > 0
      ? partitions.filter((p) => p.status === 'FAILED').length
      : partSummary.FAILED || 0;
  const totalRowsMoved =
    report?.summary?.total_rows_staged ??
    partitions.reduce((sum, p) => sum + (Number(p.row_count) || 0), 0);

  const valPassed = validations.filter((v) => v.status === 'PASS').length;
  const valFailed = validations.filter((v) => v.status === 'FAIL').length;

  const exactCount = compatList.filter((c) => (c.compatibility_status || '').toLowerCase() === 'exact').length;
  const convertedCount = compatList.filter((c) => (c.compatibility_status || '').toLowerCase() === 'converted').length;
  const unsupportedCount = compatList.filter(
    (c) => !['exact', 'converted'].includes((c.compatibility_status || '').toLowerCase()),
  ).length;
  const totalCompat = compatList.length || 1;

  const handleCancel = async () => {
    try {
      await migrationApi.cancelMigration(active.id);
      enqueueSnackbar('Migration cancelled.', { variant: 'warning' });
      await loadAllDetails();
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Unable to cancel migration.'), { variant: 'error' });
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>{active.shortId}</span>
            <span>·</span>
            <span>{active.type.toUpperCase()}</span>
            <span>·</span>
            <span>{active.pathway.toUpperCase()}</span>
          </div>
          <h1 className="wp-page-title">{active.name}</h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <StatusPill variant={getMigrationStatusVariant(active.status)} dot>
              {active.status}
            </StatusPill>
            <StatusPill variant="neutral">Cloud: {active.cloud_target.toUpperCase()}</StatusPill>
            {plan && (
              <StatusPill variant={plan.is_approved ? 'success' : 'warning'}>
                Plan v{plan.version} {plan.is_approved ? `· Approved by ${plan.approved_by}` : '· Pending approval'}
              </StatusPill>
            )}
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              Step {active.uiStep} of 9 · updated {active.updated}
            </span>
          </div>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={loadAllDetails}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          </button>
          {['RUNNING', 'APPROVED', 'PLANNING'].includes(active.lifecycle) && (
            <button type="button" className="wp-btn wp-btn--danger" onClick={handleCancel}>
              Cancel
            </button>
          )}
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={() => onNavigate('report')}
          >
            Report
          </button>
          <button
            type="button"
            className="wp-btn wp-btn--primary"
            onClick={() =>
              onNavigate(active.lifecycle === 'PLANNING' ? 'plan' : 'execute')
            }
          >
            {active.lifecycle === 'PLANNING' ? 'Review & approve plan' : 'Open execution monitor'}
          </button>
        </div>
      </div>

      {active.error_message && (() => {
        const isWarning =
          (active.status || '').toUpperCase() === 'COMPLETED_WITH_WARNINGS' ||
          (active.error_message || '').toLowerCase().startsWith('completed with warnings');
        return (
          <div
            className={`wp-banner ${isWarning ? 'wp-banner--warning' : 'wp-banner--error'}`}
            style={
              isWarning
                ? {
                    background: '#fffbeb',
                    borderColor: '#fde68a',
                    color: '#92400e',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    gap: 10,
                  }
                : {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    gap: 10,
                  }
            }
          >
            {isWarning ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            )}
            <div>{active.error_message}</div>
          </div>
        );
      })()}

      {/* 9-step horizontal workflow */}
      <section className="wp-card">
        <div className="wp-card-header">
          <h2 className="wp-card-title">Workflow</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
            9 steps · Backend status: {active.status}
          </span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(9, minmax(92px, 1fr))',
            gap: 8,
            overflowX: 'auto',
          }}
        >
          {MIGRATION_STAGES.map((s) => {
            const state =
              active.lifecycle === 'COMPLETED' || s.step <= active.completedStep
                ? 'done'
                : s.step === active.uiStep
                  ? active.lifecycle === 'FAILED'
                    ? 'error'
                    : 'active'
                  : 'pending';
            const barColor =
              state === 'done'
                ? 'var(--color-success-solid)'
                : state === 'active'
                  ? 'var(--color-brand-primary)'
                  : state === 'error'
                    ? 'var(--color-error)'
                    : '#e2e8f0';
            const targetRoute = s.route || 'overview';
            return (
              <button
                key={s.step}
                type="button"
                title={s.label}
                onClick={() => onNavigate(targetRoute)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '4px 2px',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ height: 4, borderRadius: 999, background: barColor, marginBottom: 8 }} />
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {s.step}. {s.shortLabel || s.label}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
                  {state === 'done' ? 'Done' : state === 'active' ? active.status : 'Pending'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4 KPI cards */}
      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Rows migrated</div>
          <div className="wp-kpi-value">{totalRowsMoved.toLocaleString()}</div>
          <div className="wp-kpi-sub">{loadedParts} of {totalParts} partitions loaded</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Canonical objects</div>
          <div className="wp-kpi-value">{compatList.length}</div>
          <div className="wp-kpi-sub">{exactCount} exact · {convertedCount} converted · {unsupportedCount} review</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Validation checks</div>
          <div className="wp-kpi-value">
            {validations.length > 0 ? `${valPassed} / ${validations.length}` : '—'}
          </div>
          <div className="wp-kpi-sub">
            {validations.length > 0 ? `${valPassed} passed · ${valFailed} failed` : 'Not run yet'}
          </div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Plan & approval</div>
          <div className="wp-kpi-value" style={{ fontSize: '1.25rem' }}>
            {plan ? `v${plan.version}` : '—'}
          </div>
          <div className="wp-kpi-sub">
            {plan?.is_approved
              ? `Approved by ${plan.approved_by}`
              : 'Awaiting plan approval'}
          </div>
        </div>
      </div>

      <div className="wp-grid-main-aside">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {failedParts > 0 && (
            <div className="wp-banner wp-banner--error">
              <div>
                <strong>{failedParts} partitions failed.</strong> Finished partitions are preserved in PostgreSQL manifests.
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('execute', { tab: 'recovery' })}
              >
                Review recovery
              </button>
            </div>
          )}

          {/* Persisted Migrated Tables & Partitions */}
          <section className="wp-card wp-card--flush">
            <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
              <div>
                <h2 className="wp-card-title">Migrated tables & partitions</h2>
                <p className="wp-card-subtitle">
                  Persisted partition manifests from database ({partitions.length} partitions)
                </p>
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('execute', { tab: 'partitions' })}
              >
                View all partitions
              </button>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Source table</th>
                    <th>Target table</th>
                    <th>Partition</th>
                    <th>Rows</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {partitions.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--color-text-muted)' }}>
                        No partition execution records saved for this migration yet.
                      </td>
                    </tr>
                  ) : (
                    partitions.map((p) => (
                      <tr key={p.id}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{p.table_fqn}</td>
                        <td className="wp-mono" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                          {targetBySourceFqn.get(p.table_fqn) || '—'}
                        </td>
                        <td>#{p.partition_index}</td>
                        <td>{(p.row_count ?? 0).toLocaleString()}</td>
                        <td>
                          <StatusPill variant={getMigrationStatusVariant(p.status)} dot>
                            {p.status}
                          </StatusPill>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Persisted Validation Summary */}
          {validations.length > 0 && (
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                <div>
                  <h2 className="wp-card-title">Validation results</h2>
                  <p className="wp-card-subtitle">
                    {valPassed} passed · {valFailed} failed across {validations.length} checks
                  </p>
                </div>
                <button
                  type="button"
                  className="wp-btn wp-btn--secondary wp-btn--sm"
                  onClick={() => onNavigate('validate')}
                >
                  Open validation
                </button>
              </div>
              <div className="wp-table-wrap">
                <table className="wp-table">
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Check</th>
                      <th>Source</th>
                      <th>Target</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validations.slice(0, 8).map((v) => (
                      <tr key={v.id}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{v.table_fqn}</td>
                        <td className="wp-mono">{v.check_type}</td>
                        <td className="wp-mono" style={{ fontSize: '0.73rem', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {String(v.source_value)}
                        </td>
                        <td className="wp-mono" style={{ fontSize: '0.73rem', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {String(v.target_value)}
                        </td>
                        <td>
                          <StatusPill variant={getMigrationStatusVariant(v.status)} dot>
                            {v.status}
                          </StatusPill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Configuration</h2>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('configure')}
              >
                Edit / View
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', rowGap: 10, columnGap: 14, fontSize: '0.8375rem' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Source</span>
              <span>{active.source} · {active.sourceConnection}</span>

              <span style={{ color: 'var(--color-text-muted)' }}>Destination</span>
              <span>{active.destination} · {active.destConnection}</span>

              <span style={{ color: 'var(--color-text-muted)' }}>Scope</span>
              <span>
                Database <strong>{active.sourceDb}</strong> · Schemas:{' '}
                {(active.scope?.schemas || []).join(', ') || 'All'}
              </span>

              <span style={{ color: 'var(--color-text-muted)' }}>Mode</span>
              <span>
                {active.type} · {active.migrate_schema ? 'Schema' : ''}{' '}
                {active.migrate_schema && active.migrate_data ? '&' : ''}{' '}
                {active.migrate_data ? 'Data' : ''}
              </span>

              <span style={{ color: 'var(--color-text-muted)' }}>Cloud target</span>
              <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>{active.cloud_target}</span>
            </div>
          </section>

          <section className="wp-card">
            <div className="wp-card-header">
              <div>
                <h2 className="wp-card-title">Compatibility outcome</h2>
                <p className="wp-card-subtitle">{compatList.length} canonical objects evaluated</p>
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => onNavigate('analyze')}
              >
                Open mappings
              </button>
            </div>
            <div style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', gap: 2, marginBottom: 12, background: '#e2e8f0' }}>
              {exactCount > 0 && (
                <div style={{ width: `${(exactCount / totalCompat) * 100}%`, background: '#0f766e' }} />
              )}
              {convertedCount > 0 && (
                <div style={{ width: `${(convertedCount / totalCompat) * 100}%`, background: '#d97706' }} />
              )}
              {unsupportedCount > 0 && (
                <div style={{ width: `${(unsupportedCount / totalCompat) * 100}%`, background: '#dc2626' }} />
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: '0.8125rem' }}>
              <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>● Exact {exactCount}</span>
              <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>◆ Converted {convertedCount}</span>
              <span style={{ color: 'var(--color-error)', fontWeight: 600 }}>▲ Needs review {unsupportedCount}</span>
            </div>
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Execution timeline</h2>
            </div>
            <div className="wp-activity-list">
              {logs.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                  No execution logs yet. Approve the plan in Step 5 to start execution.
                </div>
              ) : (
                logs.slice(-12).reverse().map((item) => {
                  const fullText = `[${item.step}] ${item.message || ''}`;
                  const isLong = fullText.length > 160;
                  const isExpanded = Boolean(expandedLogIds[item.id]);
                  const shownText =
                    isLong && !isExpanded ? `${fullText.slice(0, 160)}…` : fullText;

                  return (
                    <div key={item.id} className="wp-activity-item">
                      <span
                        className={`wp-dot wp-dot--${
                          item.level === 'ERROR'
                            ? 'error'
                            : item.level === 'WARNING'
                              ? 'warning'
                              : 'info'
                        }`}
                      />
                      <div>
                        <div className="wp-activity-title" title={fullText}>
                          {shownText}
                        </div>
                        {isLong && (
                          <button
                            type="button"
                            className="wp-link-btn"
                            style={{ fontSize: '0.72rem', marginTop: 2 }}
                            onClick={() =>
                              setExpandedLogIds((prev) => ({
                                ...prev,
                                [item.id]: !isExpanded,
                              }))
                            }
                          >
                            {isExpanded ? 'Show less' : 'Show full log'}
                          </button>
                        )}
                        <div className="wp-activity-meta">
                          {item.table_fqn ? `${item.table_fqn} · ` : ''}
                          {item.created_at ? new Date(item.created_at).toLocaleTimeString() : ''}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
