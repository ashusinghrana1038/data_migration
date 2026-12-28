import { useCallback, useEffect, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepEyebrow, StepGuideBanner } from '../../shared/components/StepJourneyChrome';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function PlanApprovalPage({ migration, session, onNavigate, onRefresh }) {
  const [plan, setPlan] = useState(null);
  const [waves, setWaves] = useState([]);
  const [mappingsCount, setMappingsCount] = useState(null);
  const [stepsView, setStepsView] = useState('table');
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;

  const loadPlan = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [p, w, compat] = await Promise.all([
        migrationApi.getLatestPlan(migrationId, { skipLoader: true }).catch(() => null),
        migrationApi.listWaves(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getCompatibility(migrationId, { skipLoader: true }).catch(() => []),
      ]);
      setPlan(p);
      setWaves(Array.isArray(w) ? w : []);
      setMappingsCount(Array.isArray(compat) ? compat.length : 0);
    } catch {
      // ignore
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadPlan();
    }, 0);
    return () => clearTimeout(id);
  }, [loadPlan]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const handleGeneratePlan = async () => {
    try {
      const res = await migrationApi.generatePlan(migration.id);
      enqueueSnackbar(res.message || 'Plan and execution waves generated.', { variant: 'success' });
      await loadPlan();
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to generate plan.'), { variant: 'error' });
    }
  };

  const handleApproveWave = async (waveNumber) => {
    try {
      const approver = session?.displayName || session?.username || 'admin';
      const res = await migrationApi.approveWave(migration.id, waveNumber, {
        approved_by: approver,
        auto_execute: true,
      });
      enqueueSnackbar(`Wave ${res.wave_number} approved (${res.status}).`, { variant: 'success' });
      await loadPlan();
      if (onRefresh) await onRefresh();
      onNavigate('execute');
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to approve wave.'), { variant: 'error' });
    }
  };

  const handleApproveAndLock = async () => {
    try {
      const approver = session?.displayName || session?.username || 'admin';
      const res = await migrationApi.approvePlan(migration.id, {
        approved_by: approver,
        auto_execute: true,
      });
      enqueueSnackbar(
        res.execution_started
          ? `Plan v${res.version} approved & execution started!`
          : `Plan v${res.version} approved.`,
        { variant: 'success' },
      );
      await loadPlan();
      if (onRefresh) await onRefresh();
      onNavigate('execute');
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to approve plan.'), { variant: 'error' });
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(plan || {}, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${migration.shortId}-plan-v${plan?.version || 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    enqueueSnackbar('Plan JSON downloaded.', { variant: 'info' });
  };

  const steps = Array.isArray(plan?.execution_steps) ? plan.execution_steps : [];
  const rawStrategies = plan?.partition_strategies;
  const strategies = Array.isArray(rawStrategies)
    ? rawStrategies
    : rawStrategies && typeof rawStrategies === 'object'
      ? Object.entries(rawStrategies).map(([tableFqn, cfg]) => ({
          table_fqn: tableFqn,
          ...(cfg && typeof cfg === 'object' ? cfg : {}),
        }))
      : [];
  const planLocked = Boolean(plan?.is_approved);
  const risks = Array.isArray(plan?.risks) ? plan.risks : [];
  const blockersCount = plan?.blockers_count ?? risks.filter((r) => r.level === 'BLOCKER').length;

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <StepEyebrow stepNum={5} stepName="PLAN & WAVES" migration={migration} />
          <h1 className="wp-page-title">
            Migration plan {plan ? `v${plan.version}` : ''}
          </h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 6 }}>
            <StatusPill variant={planLocked ? 'success' : 'warning'} dot>
              {planLocked ? `Approved by ${plan.approved_by}` : 'Awaiting approval'}
            </StatusPill>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              {steps.length} execution steps · deterministic
            </span>
          </div>
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            disabled={mappingsCount === 0}
            onClick={handleGeneratePlan}
          >
            {plan ? 'Regenerate plan & waves' : 'Generate plan & waves'}
          </button>
          <button type="button" className="wp-btn wp-btn--secondary" onClick={handleDownloadJson} disabled={!plan}>
            Download JSON
          </button>
          {planLocked && (
            <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('execute')}>
              Open execution monitor
            </button>
          )}
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 5 · Migration Plan & Waves"
        prerequisites="Mappings generated via AutoMapper in Step 3."
        nextAction="Click Generate plan & waves, review table strategies and Wave 1..N order, then approve & lock the plan."
      />

      {mappingsCount === 0 ? (
        <section className="wp-card" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
          <h2 className="wp-card-title" style={{ marginBottom: 6 }}>Mappings required before generating plan</h2>
          <p className="wp-card-subtitle" style={{ marginBottom: 12 }}>
            Run AutoMapper in Step 3 first so tables, views, procedures, and functions are mapped before generating the execution plan and waves.
          </p>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('analyze')}>
            Go to Mappings & AutoMapper →
          </button>
        </section>
      ) : !plan ? (
        <section className="wp-card">
          <h2 className="wp-card-title">No plan generated yet</h2>
          <p className="wp-card-subtitle" style={{ marginBottom: 12 }}>
            Generate a deterministic execution plan and dependency-ordered waves from the mapped catalog.
          </p>
          <button type="button" className="wp-btn wp-btn--primary" onClick={handleGeneratePlan}>
            Generate plan & waves
          </button>
        </section>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="wp-grid-4">
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Total source size</div>
              <div className="wp-kpi-value">{plan?.summary?.total_source_human || '—'}</div>
              <div className="wp-kpi-sub">
                {plan?.summary?.total_source_bytes != null
                  ? `${Number(plan.summary.total_source_bytes).toLocaleString()} bytes`
                  : 'Across mapped tables'}
              </div>
            </div>
            
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Blockers</div>
              <div
                className="wp-kpi-value"
                style={{ color: blockersCount > 0 ? 'var(--color-error)' : 'var(--color-success)' }}
              >
                {blockersCount}
              </div>
              <div className="wp-kpi-sub">{risks.length} total risk findings</div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Execution waves</div>
              <div className="wp-kpi-value">{waves.length}</div>
              <div className="wp-kpi-sub">{steps.length} execution steps</div>
            </div>
            <div
              className="wp-kpi-card"
              style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div className="wp-kpi-label" style={{ marginBottom: 0 }}>Approval</div>
                <StatusPill variant={planLocked ? 'success' : 'neutral'}>
                  {planLocked ? 'Approved' : 'Human-in-the-loop'}
                </StatusPill>
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                Locks on approval. Workers execute deterministically from the locked plan.
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--primary wp-btn--sm"
                style={{ width: '100%' }}
                disabled={planLocked}
                onClick={handleApproveAndLock}
              >
                Approve & Execute
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {blockersCount > 0 && (
              <div className="wp-banner wp-banner--error" style={{ fontSize: '0.82rem' }}>
                <strong>{blockersCount} BLOCKER(s) detected:</strong> Unsupported column types must be overridden in Mappings or excluded before execution.
              </div>
            )}

            {/* Risks & Mitigations */}
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                <div>
                  <h2 className="wp-card-title">Risks & mitigations ({risks.length})</h2>
                  <p className="wp-card-subtitle">Blockers, compatibility warnings, manual objects, and recommended mitigations</p>
                </div>
              </div>
              <div className="wp-table-wrap">
                <table className="wp-table" style={{ tableLayout: 'fixed', width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ width: 96 }}>Level</th>
                      <th style={{ width: 145 }}>Category</th>
                      <th style={{ width: 210 }}>Object</th>
                      <th>Message</th>
                      <th>Mitigation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {risks.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 18, color: 'var(--color-success)' }}>
                          No blockers or migration risks detected.
                        </td>
                      </tr>
                    ) : (
                      risks.map((r, idx) => (
                        <tr key={`${r.object}-${idx}`}>
                          <td>
                            <StatusPill
                              variant={
                                r.level === 'BLOCKER' || r.level === 'HIGH'
                                  ? 'error'
                                  : r.level === 'MEDIUM'
                                    ? 'warning'
                                    : 'neutral'
                              }
                              dot
                            >
                              {r.level}
                            </StatusPill>
                          </td>
                          <td className="wp-mono" style={{ fontSize: '0.73rem', whiteSpace: 'normal', wordBreak: 'break-word' }}>{r.category}</td>
                          <td className="wp-mono" style={{ fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>{r.object}</td>
                          <td style={{ fontSize: '0.78rem', whiteSpace: 'normal' }}>{r.message}</td>
                          <td style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', whiteSpace: 'normal' }}>{r.mitigation}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {(plan.excluded_objects || []).length > 0 && (
              <section className="wp-card wp-card--flush">
                <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                  <div>
                    <h2 className="wp-card-title">Excluded objects ({plan.excluded_objects.length})</h2>
                    <p className="wp-card-subtitle">Excluded in Mappings — skipped from waves, DDL, and data movement</p>
                  </div>
                </div>
                <div className="wp-table-wrap">
                  <table className="wp-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Type</th>
                        <th>Source object</th>
                        <th>Target object</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.excluded_objects.map((ex, idx) => (
                        <tr key={`${ex.source_fqn}-${idx}`}>
                          <td>
                            <StatusPill variant="neutral" dot>Excluded</StatusPill>
                          </td>
                          <td>{(ex.object_type || '').toUpperCase()}</td>
                          <td className="wp-mono" style={{ fontWeight: 600 }}>{ex.source_fqn}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
                            {ex.target_fqn || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Partition Strategy */}
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                <div>
                  <h2 className="wp-card-title">Partition strategy</h2>
                  <p className="wp-card-subtitle">{strategies.length} table partition strategies</p>
                </div>
              </div>
              <div className="wp-table-wrap">
                <table className="wp-table">
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Mode / Loader</th>
                      <th>Partitions</th>
                      <th>Rows / partition</th>
                      <th>Engine</th>
                    </tr>
                  </thead>
                  <tbody>
                    {strategies.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--color-text-muted)' }}>
                          No table partitions in strategy.
                        </td>
                      </tr>
                    ) : (
                      strategies.map((r, idx) => (
                        <tr key={r.table_fqn || idx}>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div className="wp-mono" style={{ fontWeight: 600 }}>{r.table_fqn || r.table}</div>
                            {r.target_fqn && (
                              <div className="wp-mono" style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                                → {r.target_fqn}
                              </div>
                            )}
                          </td>
                          <td>
                            <div>{r.mode || r.strategy || r.method || 'auto'}</div>
                            {r.bulk_loader && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                                {r.bulk_loader}
                              </div>
                            )}
                          </td>
                          <td>{r.num_partitions ?? r.partition_count ?? r.partitions ?? 1}</td>
                          <td>
                            {(() => {
                              const raw = r.row_count != null && r.partition_rows != null
                                ? Math.min(r.partition_rows, r.row_count)
                                : (r.partition_rows ?? r.row_count);
                              return raw != null ? Number(raw).toLocaleString() : '—';
                            })()}
                          </td>
                          <td>
                            <StatusPill variant={r.use_spark ? 'info' : 'neutral'}>
                              {r.use_spark ? 'PySpark' : 'Direct'}
                            </StatusPill>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Waves Visual Pipeline */}
            <section className="wp-card">
              <div className="wp-card-header" style={{ marginBottom: 14 }}>
                <div>
                  <h2 className="wp-card-title">Execution waves</h2>
                  <p className="wp-card-subtitle">
                    Dependency-ordered pipeline: Wave 1 (Pilot) runs first, followed by dependent Waves 2..N
                  </p>
                </div>
              </div>
              {waves.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                  No waves generated yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {waves.map((w, idx) => (
                    <div key={w.id || w.wave_number}>
                      <div
                        style={{
                          border: '1px solid var(--color-border-light)',
                          borderRadius: 'var(--radius-md)',
                          padding: '12px 14px',
                          background: '#f8fafc',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong>Wave {w.wave_number}</strong>
                            <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{w.name}</span>
                            <StatusPill variant={getMigrationStatusVariant(w.status)} dot>
                              {w.status}
                            </StatusPill>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                              {w.wave_number === 1
                                ? 'Pilot · Independent tables'
                                : `Runs after Wave ${w.wave_number - 1}`}
                            </span>
                            {w.status !== 'APPROVED' && w.status !== 'COMPLETED' && (
                              <button
                                type="button"
                                className="wp-btn wp-btn--primary wp-btn--sm"
                                onClick={() => handleApproveWave(w.wave_number)}
                              >
                                Approve & run wave
                              </button>
                            )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {(w.tables || []).map((tbl) => (
                            <span
                              key={tbl}
                              className="wp-mono"
                              style={{
                                fontSize: '0.74rem',
                                padding: '4px 10px',
                                borderRadius: 6,
                                background: '#ffffff',
                                border: '1px solid var(--color-border-light)',
                                fontWeight: 600,
                              }}
                            >
                              {tbl}
                            </span>
                          ))}
                        </div>
                      </div>
                      {idx < waves.length - 1 && (
                        <div style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--color-text-muted)', padding: '4px 0' }}>
                          ↓ depends on Wave {w.wave_number}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Execution steps */}
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                <div>
                  <h2 className="wp-card-title">Execution steps ({steps.length})</h2>
                  <p className="wp-card-subtitle">Immutable sequence executed by workers</p>
                </div>
                <div className="wp-filter-pills">
                  <button
                    type="button"
                    className={`wp-filter-pill ${stepsView === 'table' ? 'is-active' : ''}`}
                    onClick={() => setStepsView('table')}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    className={`wp-filter-pill ${stepsView === 'json' ? 'is-active' : ''}`}
                    onClick={() => setStepsView('json')}
                  >
                    JSON
                  </button>
                </div>
              </div>

              {stepsView === 'table' ? (
                <div className="wp-table-wrap">
                  <table className="wp-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Phase</th>
                        <th>Action</th>
                        <th>Source</th>
                        <th>Target</th>
                      </tr>
                    </thead>
                    <tbody>
                      {steps.map((s, idx) => (
                        <tr key={idx}>
                          <td>{s.step ?? idx + 1}</td>
                          <td><StatusPill variant="neutral">{s.phase || 'step'}</StatusPill></td>
                          <td className="wp-mono" style={{ fontWeight: 600 }}>{s.action || s.stage}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{s.source || '—'}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem' }}>
                            {s.target || s.table_fqn || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: 16 }}>
                  <pre className="wp-code-block">{JSON.stringify(steps, null, 2)}</pre>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <JourneyFooter
        prev={{ id: 'quality', label: '4. Data Quality Rules' }}
        currentLabel="Step 5 · Plan & Waves"
        next={{ id: 'execute', label: '6. Execute' }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
