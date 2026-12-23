import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepGuideBanner } from '../../shared/components/StepJourneyChrome';
import { mapBackendStepToUiStep } from '../../utils/migrationMapper';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

function buildSourceDdl(obj) {
  if (!obj) return '';
  if (obj.object_type !== 'table') {
    return obj.source_schema?.source_sql || obj.source_schema?.definition_sql || `-- ${obj.object_type.toUpperCase()} ${obj.source_fqn}`;
  }
  const cols = obj.source_schema?.columns || obj.target_schema?.columns || [];
  if (cols.length === 0) return `CREATE TABLE ${obj.source_fqn};`;
  const lines = cols.map((c) => `  ${(c.name || '').toUpperCase()} ${c.source_type || c.data_type || 'VARIANT'}${c.nullable === false ? ' NOT NULL' : ''}`);
  return `CREATE TABLE ${obj.source_fqn} (\n${lines.join(',\n')}\n);`;
}

function buildTargetDdl(obj, destinationType = 'databricks') {
  if (!obj) return '';
  if (obj.object_type !== 'table') {
    if (obj.translated_sql) return obj.translated_sql;
    if ((obj.compatibility_status || '').toUpperCase() === 'UNSUPPORTED' || obj.excluded) {
      return `-- Not generated (${obj.excluded ? 'Excluded' : 'Unsupported'})`;
    }
    return `-- ${obj.target_fqn || obj.source_fqn}`;
  }
  if (obj.excluded || (obj.compatibility_status || '').toUpperCase() === 'UNSUPPORTED') {
    return `-- Skipped (${obj.excluded ? 'Excluded in Mappings' : 'Contains unsupported column types'})`;
  }
  const cols = obj.target_schema?.columns || [];
  const isDatabricks = (destinationType || '').toLowerCase() === 'databricks';
  const suffix = isDatabricks ? ' USING DELTA;' : ';';
  if (cols.length === 0) return `CREATE OR REPLACE TABLE ${obj.target_fqn}${suffix}`;
  const lines = cols
    .filter((c) => c.target_type)
    .map((c) => `  ${c.target_name || c.name} ${c.target_type}${c.nullable === false ? ' NOT NULL' : ''}`);
  return `CREATE OR REPLACE TABLE ${obj.target_fqn} (\n${lines.join(',\n')}\n)${suffix}`;
}

export function ExecutionMonitorPage({ migration, initialTab = 'monitor', onNavigate, onRefresh }) {
  const [tab, setTab] = useState(initialTab);
  const [statusData, setStatusData] = useState(null);
  const [partitions, setPartitions] = useState([]);
  const [logs, setLogs] = useState([]);
  const [waves, setWaves] = useState([]);
  const [compatObjects, setCompatObjects] = useState([]);
  const [quarantineRecords, setQuarantineRecords] = useState([]);
  const [cdcCheckpoints, setCdcCheckpoints] = useState([]);
  const [cdcSyncing, setCdcSyncing] = useState(false);
  const [boardSearch, setBoardSearch] = useState('');
  const [boardFilter, setBoardFilter] = useState('All');
  const [selectedBoardItem, setSelectedBoardItem] = useState(null);
  const [drawerTab, setDrawerTab] = useState('overview');
  const [wsState, setWsState] = useState('disconnected');
  const [partFilter, setPartFilter] = useState('All');
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;
  const migrationStatusProp = migration?.status;
  const migrationStepProp = migration?.current_step;

  const fetchSnapshot = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [st, parts, lgs, cdc, wvs, compat, qRecs] = await Promise.all([
        migrationApi.getMigrationStatus(migrationId),
        migrationApi.listPartitions(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getExecutionLogs(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getCdcStatus(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.listWaves(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getCompatibility(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.listQuarantineRecords(migrationId, { skipLoader: true }).catch(() => []),
      ]);
      setStatusData(st);
      setPartitions(Array.isArray(parts) ? parts : []);
      setLogs(Array.isArray(lgs) ? lgs : []);
      setCdcCheckpoints(Array.isArray(cdc) ? cdc : []);
      setWaves(Array.isArray(wvs) ? wvs : []);
      setCompatObjects(Array.isArray(compat) ? compat : []);
      setQuarantineRecords(Array.isArray(qRecs) ? qRecs : []);
      if (
        st &&
        onRefresh &&
        (st.status !== migrationStatusProp || Number(st.current_step) !== Number(migrationStepProp))
      ) {
        onRefresh();
      }
    } catch {
      // ignore polling errors
    }
  }, [migrationId, migrationStatusProp, migrationStepProp, onRefresh]);

  useEffect(() => {
    const id = setTimeout(() => {
      void fetchSnapshot();
    }, 0);
    return () => clearTimeout(id);
  }, [fetchSnapshot]);

  const migrationStatus = statusData?.status || migration?.status || '';
  const isTerminal = ['COMPLETED', 'FAILED', 'CANCELLED'].includes(migrationStatus.toUpperCase());

  // Live WebSocket stream + polling fallback only while migration is active
  useEffect(() => {
    if (!migrationId || isTerminal) return undefined;
    let pollTimer = null;
    const ws = migrationApi.createProgressSocket(migrationId, {
      onMessage: (msg) => {
        if (msg.error) return;
        setWsState('live');
        setStatusData((prev) => ({ ...(prev || {}), ...msg }));
        fetchSnapshot();
        if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(msg.status) && onRefresh) {
          onRefresh();
        }
      },
      onError: () => {
        setWsState('polling');
      },
      onClose: () => {
        setWsState('closed');
      },
    });

    ws.onopen = () => setWsState('live');

    pollTimer = setInterval(() => {
      fetchSnapshot();
    }, 3000);

    return () => {
      if (pollTimer) clearInterval(pollTimer);
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
    };
  }, [migrationId, isTerminal, fetchSnapshot, onRefresh]);

  const liveStatus = migrationStatus || 'CREATED';
  const currentStep = statusData?.current_step ?? migration?.current_step ?? 1;
  const { uiStep } = mapBackendStepToUiStep(liveStatus, currentStep);
  const summary = statusData?.partition_summary || {};
  const totalRowsLoaded = useMemo(
    () => partitions.reduce((sum, p) => sum + (Number(p.row_count) || 0), 0),
    [partitions],
  );
  const failedPartitions = useMemo(
    () => partitions.filter((p) => p.status === 'FAILED'),
    [partitions],
  );
  const filteredPartitions = useMemo(() => {
    if (partFilter === 'All') return partitions;
    return partitions.filter((p) => p.status === partFilter);
  }, [partitions, partFilter]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const handleExecute = async () => {
    try {
      const res = await migrationApi.executeMigration(migration.id);
      enqueueSnackbar(res.message || 'Execution started.', { variant: 'success' });
      await fetchSnapshot();
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to start execution.'), { variant: 'error' });
    }
  };

  const handleRetryFailed = async () => {
    try {
      const res = await migrationApi.retryFailedPartitions(migration.id);
      enqueueSnackbar(res.message || 'Partition retry started.', { variant: 'success' });
      await fetchSnapshot();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to retry partitions.'), { variant: 'error' });
    }
  };

  const handleCancel = async () => {
    try {
      await migrationApi.cancelMigration(migration.id);
      enqueueSnackbar('Migration cancelled.', { variant: 'warning' });
      await fetchSnapshot();
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to cancel migration.'), { variant: 'error' });
    }
  };

  const handlePromoteQuarantine = async (recordId, status) => {
    try {
      const updated = await migrationApi.promoteQuarantineRecord(migration.id, recordId, status);
      setQuarantineRecords((prev) => prev.map((q) => (q.id === recordId ? { ...q, status: updated.status } : q)));
      enqueueSnackbar(`Quarantine batch marked ${updated.status}.`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to update quarantine record.'), { variant: 'error' });
    }
  };

  const handleTriggerCdcSync = async () => {
    setCdcSyncing(true);
    try {
      const res = await migrationApi.triggerCdcSync(migration.id);
      enqueueSnackbar(
        `CDC sync completed: ${res.tables_synced} tables, ${res.rows_upserted} rows upserted.`,
        { variant: 'success' },
      );
      await fetchSnapshot();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'CDC sync failed.'), { variant: 'error' });
    } finally {
      setCdcSyncing(false);
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 6 OF 9 · EXECUTION MONITOR</span>
          </div>
          <h1 className="wp-page-title">{migration.name}</h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 6 }}>
            <StatusPill variant={getMigrationStatusVariant(liveStatus)} dot>
              {liveStatus}
            </StatusPill>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              Step {uiStep} of 9 · {migration.pathway}
            </span>
          </div>
        </div>
        <div className="wp-header-actions">
          {liveStatus === 'APPROVED' && (
            <button type="button" className="wp-btn wp-btn--primary" onClick={handleExecute}>
              Execute now
            </button>
          )}
          {failedPartitions.length > 0 && (
            <button type="button" className="wp-btn wp-btn--secondary" onClick={handleRetryFailed}>
              Retry failed ({failedPartitions.length})
            </button>
          )}
          {!['COMPLETED', 'CANCELLED'].includes(liveStatus) && (
            <button type="button" className="wp-btn wp-btn--danger" onClick={handleCancel}>
              Cancel run
            </button>
          )}
          {liveStatus === 'COMPLETED' && (
            <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('validate')}>
              View validation & report
            </button>
          )}
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 6 · Execution & Wave Monitor"
        prerequisites="Migration plan & waves approved in Step 5."
        nextAction="Click Execute now (or monitor auto-started run) to track wave extraction, Databricks loading, deferred views/procedures/functions, and logs."
      />

      {['CREATED', 'DISCOVERING', 'PLANNING'].includes((liveStatus || '').toUpperCase()) && (
        <section className="wp-card" style={{ marginBottom: 16, background: '#fffbeb', border: '1px solid #fde68a' }}>
          <h2 className="wp-card-title" style={{ marginBottom: 6 }}>Plan approval required before execution</h2>
          <p className="wp-card-subtitle" style={{ marginBottom: 12 }}>
            Current status is <strong>{liveStatus || 'CREATED'}</strong>. Generate and approve the migration plan in Step 5 before starting execution.
          </p>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('plan')}>
            Go to Plan & Waves →
          </button>
        </section>
      )}

      <div className="wp-tabs">
        <button type="button" className={`wp-tab ${tab === 'monitor' ? 'is-active' : ''}`} onClick={() => setTab('monitor')}>
          Monitor
        </button>
        <button type="button" className={`wp-tab ${tab === 'partitions' ? 'is-active' : ''}`} onClick={() => setTab('partitions')}>
          Partitions ({partitions.length})
        </button>
        <button type="button" className={`wp-tab ${tab === 'recovery' ? 'is-active' : ''}`} onClick={() => setTab('recovery')}>
          Recovery
          {failedPartitions.length > 0 && <span className="app-sidebar__badge">{failedPartitions.length}</span>}
        </button>
        {(migration?.migration_type || migration?.type || '').toLowerCase() === 'incremental' && (
          <button type="button" className={`wp-tab ${tab === 'cdc' ? 'is-active' : ''}`} onClick={() => setTab('cdc')}>
            CDC Sync ({cdcCheckpoints.length})
          </button>
        )}
      </div>

      {tab === 'monitor' && (
        <>
          {(() => {
            const kpis = statusData?.execution_kpis || {};
            const totalPlanned = kpis.total_planned_tables ?? waves.reduce((s, w) => s + (w.tables || []).length, 0);
            const tablesMigrated = kpis.tables_migrated ?? 0;
            const tablesRunning = kpis.tables_running ?? 0;
            const tablesPending = kpis.tables_pending ?? Math.max(0, totalPlanned - tablesMigrated - tablesRunning);
            const tablesFailed = kpis.tables_failed ?? 0;
            const rowsMigrated = kpis.rows_migrated ?? totalRowsLoaded;
            const bytesMigrated = kpis.bytes_migrated ?? 0;
            const totalPlannedBytes = kpis.total_planned_bytes ?? 0;
            const formatBytes = (b) => {
              const n = Number(b) || 0;
              if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
              if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
              if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
              return `${n} B`;
            };
            const totalWaves = kpis.total_waves ?? waves.length;
            const wavesCompleted = kpis.waves_completed ?? 0;
            const wavesRunning = kpis.waves_running ?? 0;
            const wavesPending = kpis.waves_pending ?? Math.max(0, totalWaves - wavesCompleted - wavesRunning);
            const blockedObjects = kpis.blocked_objects ?? 0;

            return (
              <div className="wp-grid-5">
                <div className="wp-kpi-card" style={{ borderTop: '3px solid #2563eb' }}>
                  <div className="wp-kpi-label">Tables migrated</div>
                  <div className="wp-kpi-value">
                    {tablesMigrated} <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--color-text-muted)' }}>/ {totalPlanned}</span>
                  </div>
                  <div className="wp-kpi-sub">
                    {tablesRunning} running · {tablesPending} pending
                  </div>
                </div>
                <div className="wp-kpi-card" style={{ borderTop: '3px solid #0891b2' }}>
                  <div className="wp-kpi-label">Data volume</div>
                  <div className="wp-kpi-value">{formatBytes(bytesMigrated)}</div>
                  <div className="wp-kpi-sub">
                    of {formatBytes(totalPlannedBytes)} · {rowsMigrated.toLocaleString()} rows
                  </div>
                </div>
                <div className="wp-kpi-card" style={{ borderTop: '3px solid #16a34a' }}>
                  <div className="wp-kpi-label">Waves completed</div>
                  <div className="wp-kpi-value">
                    {wavesCompleted} <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--color-text-muted)' }}>/ {totalWaves}</span>
                  </div>
                  <div className="wp-kpi-sub">
                    {wavesRunning > 0
                      ? `${wavesRunning} ${wavesRunning === 1 ? 'wave' : 'waves'} running`
                      : wavesPending > 0
                        ? `${wavesPending} ${wavesPending === 1 ? 'wave' : 'waves'} pending`
                        : totalWaves > 0
                          ? 'All waves finished'
                          : 'No waves generated'}
                  </div>
                </div>
                <div className="wp-kpi-card" style={{ borderTop: `3px solid ${tablesFailed > 0 ? '#dc2626' : '#94a3b8'}` }}>
                  <div className="wp-kpi-label">Failed</div>
                  <div className="wp-kpi-value" style={{ color: tablesFailed > 0 ? 'var(--color-error)' : 'inherit' }}>
                    {tablesFailed}
                  </div>
                  <div className="wp-kpi-sub">
                    Execution failures
                  </div>
                </div>
                <div className="wp-kpi-card" style={{ borderTop: `3px solid ${blockedObjects > 0 ? '#6d28d9' : '#94a3b8'}` }}>
                  <div className="wp-kpi-label">Blocked</div>
                  <div className="wp-kpi-value" style={{ color: blockedObjects > 0 ? '#6d28d9' : 'inherit' }}>
                    {blockedObjects}
                  </div>
                  <div className="wp-kpi-sub">
                    Unsupported / excluded
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Migration Board (Waves x Tables) */}
          <section className="wp-card" style={{ marginTop: 16 }}>
            <div className="wp-card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 className="wp-card-title">Migration board</h2>
                <p className="wp-card-subtitle">Live wave-by-wave table migration progress</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="wp-input"
                  style={{ width: 190, height: 30, fontSize: '0.78rem' }}
                  placeholder="Find an object..."
                  value={boardSearch}
                  onChange={(e) => setBoardSearch(e.target.value)}
                />
                <div className="wp-filter-pills">
                  {[
                    { id: 'All', dot: null },
                    { id: 'Pending', dot: '#64748b' },
                    { id: 'Running', dot: '#2563eb' },
                    { id: 'Completed', dot: '#047857' },
                    { id: 'Failed', dot: '#dc2626' },
                    { id: 'Blocked', dot: '#6d28d9' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`wp-filter-pill ${boardFilter === f.id ? 'is-active' : ''}`}
                      style={{ height: 26, fontSize: '0.72rem', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={() => setBoardFilter(f.id)}
                    >
                      {f.dot && (
                        <span
                          aria-hidden="true"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: f.dot,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      {f.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {waves.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                No waves generated yet. Generate a plan & waves in Step 5 to see the migration board.
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  gap: 14,
                  overflowX: 'auto',
                  paddingBottom: 8,
                  alignItems: 'flex-start',
                }}
              >
                {waves.map((w, wIdx) => {
                  const q = boardSearch.trim().toLowerCase();
                  const isLastWave = wIdx === waves.length - 1;
                  const waveCodeObjects = isLastWave
                    ? compatObjects
                      .filter(
                        (o) =>
                          !['schema', 'table', 'primary_key', 'foreign_key'].includes((o.object_type || '').toLowerCase()) &&
                          !o.excluded,
                      )
                      .map((o) => {
                        const isBlockedObj = ['MANUAL', 'SKIPPED', 'UNSUPPORTED'].includes(
                          (o.compatibility_status || '').toUpperCase(),
                        );
                        const metaOk = logs.some(
                          (l) =>
                            Number(l.step) === 6 &&
                            (l.message || '').toLowerCase().includes('metadata') &&
                            l.level !== 'ERROR',
                        );
                        const metaErr = logs.some(
                          (l) =>
                            Number(l.step) === 6 &&
                            (l.message || '').toLowerCase().includes('metadata') &&
                            l.level === 'ERROR',
                        );
                        const allPartsLoaded =
                          partitions.length > 0 && partitions.every((p) => p.status === 'LOADED');
                        const tblStatus = isBlockedObj
                          ? 'Blocked'
                          : liveStatus === 'COMPLETED' || metaOk
                            ? 'Completed'
                            : metaErr
                              ? 'Failed'
                              : liveStatus === 'RUNNING' && allPartsLoaded
                                ? 'Running'
                                : 'Pending';
                        return {
                          tbl: o.source_fqn,
                          type: o.object_type,
                          tblStatus,
                          rows: 0,
                        };
                      })
                    : [];
                  const allTables = [
                    ...(w.tables || []).map((tbl) => {
                      const tblParts = partitions.filter((p) => p.table_fqn === tbl);
                      const hasFailed = tblParts.some((p) => p.status === 'FAILED');
                      const allLoaded = tblParts.length > 0 && tblParts.every((p) => p.status === 'LOADED');
                      const inProgress = tblParts.some((p) => ['STAGED', 'EXTRACTED', 'LOADING'].includes(p.status));
                      const tblStatus = hasFailed
                        ? 'Failed'
                        : allLoaded
                          ? 'Completed'
                          : inProgress
                            ? 'Running'
                            : 'Pending';
                      const rows = tblParts.reduce((s, p) => s + (p.row_count || 0), 0);
                      return { tbl, type: 'table', tblStatus, rows };
                    }),
                    ...waveCodeObjects,
                  ];

                  const runnableTables = allTables.filter((c) => c.tblStatus !== 'Blocked');
                  const succeededCount = runnableTables.filter((c) => c.tblStatus === 'Completed').length;
                  const failedCount = runnableTables.filter((c) => c.tblStatus === 'Failed').length;
                  const effectiveWaveStatus =
                    failedCount > 0
                      ? 'FAILED'
                      : runnableTables.length > 0 && succeededCount === runnableTables.length
                        ? 'COMPLETED'
                        : liveStatus === 'COMPLETED'
                          ? 'COMPLETED'
                          : w.status;
                  const waveAccent =
                    effectiveWaveStatus === 'COMPLETED'
                      ? '#0f766e'
                      : effectiveWaveStatus === 'FAILED'
                        ? '#dc2626'
                        : effectiveWaveStatus === 'RUNNING'
                          ? '#2563eb'
                          : '#64748b';
                  const pct = allTables.length > 0 ? Math.round((succeededCount / allTables.length) * 100) : 0;

                  const cards = allTables.filter((c) => {
                    if (q && !c.tbl.toLowerCase().includes(q)) return false;
                    if (boardFilter !== 'All' && c.tblStatus !== boardFilter) return false;
                    return true;
                  });

                  return (
                    <div
                      key={w.id || w.wave_number}
                      style={{
                        flex: '0 0 260px',
                        border: '1px solid var(--color-border-light)',
                        borderTop: `3px solid ${waveAccent}`,
                        borderRadius: 'var(--radius-md)',
                        padding: 14,
                        background: '#f8fafc',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div>
                          <strong style={{ fontSize: '0.85rem' }}>Wave {w.wave_number}</strong>
                          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{w.name}</div>
                        </div>
                        <StatusPill variant={getMigrationStatusVariant(effectiveWaveStatus)} dot>
                          {effectiveWaveStatus}
                        </StatusPill>
                      </div>



                      {cards.length === 0 ? (
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', padding: '6px 0' }}>
                          No matching tables
                        </div>
                      ) : (
                        cards.map((c) => {
                          const cardBorder =
                            c.tblStatus === 'Completed'
                              ? '#0f766e'
                              : c.tblStatus === 'Failed'
                                ? '#dc2626'
                                : c.tblStatus === 'Blocked'
                                  ? '#6d28d9'
                                  : c.tblStatus === 'Running'
                                    ? '#2563eb'
                                    : '#cbd5e1';
                          return (
                            <div
                              key={c.tbl}
                              className="wp-board-card"
                              title={c.tbl}
                              onClick={() => {
                                setSelectedBoardItem({
                                  fqn: c.tbl,
                                  waveLabel: `Wave ${w.wave_number}`,
                                  status: c.tblStatus,
                                });
                                setDrawerTab('overview');
                              }}
                              style={{
                                background: '#ffffff',
                                border: '1px solid var(--color-border-light)',
                                borderLeft: `3px solid ${cardBorder}`,
                                borderRadius: 8,
                                padding: '9px 11px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                cursor: 'pointer',
                                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                              }}
                            >
                              <div className="wp-mono" style={{ fontSize: '0.76rem', fontWeight: 600, wordBreak: 'break-word' }}>
                                {c.tbl.split('.').slice(-2).join('.')}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <StatusPill
                                  variant={
                                    c.tblStatus === 'Completed'
                                      ? 'success'
                                      : c.tblStatus === 'Failed'
                                        ? 'error'
                                        : c.tblStatus === 'Blocked'
                                          ? 'purple'
                                          : c.tblStatus === 'Running'
                                            ? 'info'
                                            : 'neutral'
                                  }
                                  dot
                                >
                                  {c.tblStatus}
                                </StatusPill>
                                <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                                  {c.type === 'table'
                                    ? c.rows > 0 ? `${c.rows.toLocaleString()} rows` : '—'
                                    : (c.type || '').toUpperCase()}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  );
                })}
                {(() => {
                  const q = boardSearch.trim().toLowerCase();
                  const deferredObjects = compatObjects
                    .filter((o) => !['schema', 'table', 'primary_key', 'foreign_key'].includes((o.object_type || '').toLowerCase()) && !o.excluded && !['MANUAL', 'SKIPPED', 'UNSUPPORTED'].includes((o.compatibility_status || '').toUpperCase()))
                    .map((o) => ({
                      fqn: o.source_fqn,
                      type: o.object_type,
                      tblStatus: liveStatus === 'COMPLETED' ? 'Completed' : liveStatus === 'FAILED' && currentStep >= 9 ? 'Failed' : 'Pending',
                    }))
                    .filter((c) => (!q || c.fqn.toLowerCase().includes(q)) && (boardFilter === 'All' || c.tblStatus === boardFilter));
                  const deferred = [];

                  const manualOrBlocked = compatObjects
                    .filter((o) => {
                      const t = (o.object_type || '').toLowerCase();
                      if (t === 'schema' || t === 'primary_key' || t === 'foreign_key') return false;
                      if (o.excluded) return true;
                      return (
                        t === 'table' &&
                        ['MANUAL', 'SKIPPED', 'UNSUPPORTED'].includes((o.compatibility_status || '').toUpperCase())
                      );
                    })
                    .map((o) => ({
                      fqn: o.source_fqn,
                      type: o.object_type,
                      label: 'Blocked',
                    }))
                    .filter((c) => (!q || c.fqn.toLowerCase().includes(q)) && (boardFilter === 'All' || boardFilter === 'Blocked'));

                  return (
                    <>
                      {deferred.length > 0 && (
                        <div
                          style={{
                            flex: '0 0 260px',
                            border: '1px solid var(--color-border-light)',
                            borderTop: `3px solid ${liveStatus === 'COMPLETED' ? '#0f766e' : '#64748b'}`,
                            borderRadius: 'var(--radius-md)',
                            padding: 14,
                            background: '#f8fafc',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <strong style={{ fontSize: '0.85rem' }}>Wave {waves.length + 1} · Objects</strong>
                              <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Views, UDFs, Procs, PK/FK</div>
                            </div>
                            <StatusPill variant={liveStatus === 'COMPLETED' ? 'success' : 'neutral'} dot>
                              {liveStatus === 'COMPLETED' ? 'COMPLETED' : 'DEFERRED'}
                            </StatusPill>
                          </div>
                          {deferred.map((c) => (
                            <div
                              key={c.fqn}
                              className="wp-board-card"
                              title={c.fqn}
                              style={{
                                background: '#ffffff',
                                border: '1px solid var(--color-border-light)',
                                borderLeft: `3px solid ${c.tblStatus === 'Completed' ? '#0f766e' : c.tblStatus === 'Failed' ? '#dc2626' : '#cbd5e1'}`,
                                borderRadius: 8,
                                padding: '9px 11px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                              }}
                            >
                              <div className="wp-mono" style={{ fontSize: '0.75rem', fontWeight: 600, wordBreak: 'break-word' }}>
                                {c.fqn.split('.').slice(-2).join('.')}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <StatusPill variant={c.tblStatus === 'Completed' ? 'success' : c.tblStatus === 'Failed' ? 'error' : 'neutral'} dot>
                                  {c.tblStatus}
                                </StatusPill>
                                <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>{c.type}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {manualOrBlocked.length > 0 && (
                        <div
                          style={{
                            flex: '0 0 260px',
                            border: '1px solid var(--color-border-light)',
                            borderTop: '3px solid #6d28d9',
                            borderRadius: 'var(--radius-md)',
                            padding: 14,
                            background: '#f5f3ff',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <strong style={{ fontSize: '0.85rem' }}>Not in a wave</strong>
                              <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Blocked</div>
                            </div>
                            <StatusPill variant="purple" dot>{manualOrBlocked.length}</StatusPill>
                          </div>
                          {manualOrBlocked.map((c) => (
                            <div
                              key={c.fqn}
                              className="wp-board-card"
                              title={c.fqn}
                              onClick={() => {
                                setSelectedBoardItem({
                                  fqn: c.fqn,
                                  waveLabel: 'Not in a wave',
                                  status: c.label,
                                });
                                setDrawerTab('overview');
                              }}
                              style={{
                                background: '#ffffff',
                                border: '1px solid #ddd6fe',
                                borderLeft: '3px solid #6d28d9',
                                borderRadius: 8,
                                padding: '9px 11px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                cursor: 'pointer',
                              }}
                            >
                              <div className="wp-mono" style={{ fontSize: '0.75rem', fontWeight: 600, wordBreak: 'break-word' }}>
                                {c.fqn.split('.').slice(-2).join('.')}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <StatusPill variant="purple" dot>{c.label}</StatusPill>
                                <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>{c.type}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </section>

          <div className="wp-grid-main-aside">
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
                <h2 className="wp-card-title">Partition manifests</h2>
              </div>
              <div className="wp-table-wrap">
                <table className="wp-table">
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Partition</th>
                      <th>Rows</th>
                      <th>Retries</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partitions.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                          No partitions dispatched yet.
                        </td>
                      </tr>
                    ) : (
                      partitions.slice(0, 15).map((p) => (
                        <tr key={p.id}>
                          <td className="wp-mono" style={{ fontWeight: 600 }}>{p.table_fqn}</td>
                          <td>#{p.partition_index}</td>
                          <td>{p.row_count ?? 0}</td>
                          <td>{p.retry_count ?? 0}</td>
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

            <section className="wp-card">
              <div className="wp-card-header">
                <h2 className="wp-card-title">Execution log</h2>
                <StatusPill variant="success" dot>Live</StatusPill>
              </div>
              <pre className="wp-code-block" style={{ fontSize: '0.72rem', whiteSpace: 'pre-wrap', maxHeight: 360, overflowY: 'auto' }}>
                {logs.length === 0
                  ? 'Waiting for execution logs...'
                  : logs
                    .map(
                      (l) =>
                        `${l.created_at ? new Date(l.created_at).toLocaleTimeString() : ''} [${l.level}] ${l.step}${l.table_fqn ? ` (${l.table_fqn})` : ''}: ${l.message}`,
                    )
                    .join('\n')}
              </pre>
            </section>
          </div>
        </>
      )}

      {tab === 'partitions' && (
        <section className="wp-card wp-card--flush">
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--color-border-light)' }} className="wp-filter-pills">
            {['All', 'LOADED', 'STAGED', 'EXTRACTED', 'PENDING', 'FAILED'].map((f) => (
              <button
                key={f}
                type="button"
                className={`wp-filter-pill ${partFilter === f ? 'is-active' : ''}`}
                onClick={() => setPartFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Partition</th>
                  <th>Range</th>
                  <th>Rows</th>
                  <th>Staging URI</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredPartitions.map((p) => (
                  <tr key={p.id}>
                    <td className="wp-mono" style={{ fontWeight: 600 }}>{p.table_fqn}</td>
                    <td>#{p.partition_index}</td>
                    <td className="wp-mono" style={{ fontSize: '0.75rem' }}>
                      {p.range_start ?? '—'} .. {p.range_end ?? '—'}
                    </td>
                    <td>{p.row_count ?? 0}</td>
                    <td className="wp-mono" style={{ fontSize: '0.74rem' }}>{p.staging_uri || '—'}</td>
                    <td>
                      <StatusPill variant={getMigrationStatusVariant(p.status)} dot>
                        {p.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'recovery' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="wp-banner wp-banner--info">
            <span>
              <strong>Idempotent failure recovery:</strong> Only FAILED / PENDING partitions are retried. Finished partitions remain LOADED.
            </span>
            {failedPartitions.length > 0 && (
              <button type="button" className="wp-btn wp-btn--primary wp-btn--sm" onClick={handleRetryFailed}>
                Retry all failed ({failedPartitions.length})
              </button>
            )}
          </div>
          <section className="wp-card wp-card--flush">
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Partition</th>
                    <th>Staging URI</th>
                    <th>Retries</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {failedPartitions.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-success)' }}>
                        No failed partitions.
                      </td>
                    </tr>
                  ) : (
                    failedPartitions.map((p) => (
                      <tr key={p.id}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{p.table_fqn}</td>
                        <td>#{p.partition_index}</td>
                        <td className="wp-mono" style={{ fontSize: '0.75rem' }}>{p.staging_uri || '—'}</td>
                        <td>{p.retry_count}</td>
                        <td style={{ color: 'var(--color-error)' }}>{p.error_message || 'Unknown error'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'quarantine' && (
        <section className="wp-card wp-card--flush">
          <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
            <div>
              <h2 className="wp-card-title">Quarantine zone ({quarantineRecords.length})</h2>
              <p className="wp-card-subtitle">Rows that failed Data Quality rules during PySpark staging</p>
            </div>
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Rows read</th>
                  <th>Good rows</th>
                  <th>Bad rows</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {quarantineRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                      No quarantined rows recorded for this migration.
                    </td>
                  </tr>
                ) : (
                  quarantineRecords.map((q) => (
                    <tr key={q.id}>
                      <td className="wp-mono" style={{ fontWeight: 600 }}>{q.table_fqn}</td>
                      <td>{q.rows_read}</td>
                      <td style={{ color: 'var(--color-success)', fontWeight: 600 }}>{q.good_rows}</td>
                      <td style={{ color: q.bad_rows > 0 ? 'var(--color-error)' : 'inherit', fontWeight: 600 }}>{q.bad_rows}</td>
                      <td><StatusPill variant={q.status === 'PROMOTED' ? 'success' : q.status === 'DISCARDED' ? 'neutral' : 'warning'} dot>{q.status}</StatusPill></td>
                      <td style={{ display: 'flex', gap: 6 }}>
                        {q.status === 'HELD' && (
                          <>
                            <button type="button" className="wp-btn wp-btn--primary wp-btn--sm" onClick={() => handlePromoteQuarantine(q.id, 'PROMOTED')}>
                              Promote
                            </button>
                            <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={() => handlePromoteQuarantine(q.id, 'DISCARDED')}>
                              Discard
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'cdc' && (migration?.migration_type || migration?.type || '').toLowerCase() === 'incremental' && (
        <section className="wp-card wp-card--flush">
          <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
            <div>
              <h2 className="wp-card-title">Incremental / CDC Sync (Watermark & Delta MERGE)</h2>
              <p className="wp-card-subtitle">
                Syncs incremental changes from Snowflake into Databricks Delta tables using MERGE INTO.
              </p>
            </div>
            <button
              type="button"
              className="wp-btn wp-btn--primary wp-btn--sm"
              disabled={cdcSyncing}
              onClick={handleTriggerCdcSync}
            >
              {cdcSyncing ? 'Syncing...' : 'Run delta sync'}
            </button>
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Provider</th>
                  <th>Watermark column</th>
                  <th>Last watermark / offset</th>
                  <th>Rows upserted</th>
                  <th>Last synced</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {cdcCheckpoints.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                      No CDC checkpoints yet. Click <strong>Run delta sync</strong> to sync incremental changes.
                    </td>
                  </tr>
                ) : (
                  cdcCheckpoints.map((checkpoint) => (
                    <tr key={checkpoint.id}>
                      <td className="wp-mono" style={{ fontWeight: 600 }}>{checkpoint.table_fqn}</td>
                      <td>{checkpoint.provider_type}</td>
                      <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{checkpoint.watermark_column || '—'}</td>
                      <td className="wp-mono" style={{ fontSize: '0.74rem' }}>{checkpoint.last_offset_or_watermark || '—'}</td>
                      <td>{checkpoint.rows_upserted}</td>
                      <td style={{ fontSize: '0.76rem' }}>
                        {checkpoint.last_synced_at ? new Date(checkpoint.last_synced_at).toLocaleString() : '—'}
                      </td>
                      <td>
                        <StatusPill variant="success" dot>{checkpoint.status}</StatusPill>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <JourneyFooter
        prev={{ id: 'plan', label: '5. Plan & Waves' }}
        currentLabel="Step 6 · Execute"
        next={{ id: 'quarantine', label: '7. Quarantine' }}
        onNavigate={onNavigate}
      />

      {selectedBoardItem && (() => {
        const compatObj = compatObjects.find(
          (o) => (o.source_fqn || '').toUpperCase() === (selectedBoardItem.fqn || '').toUpperCase(),
        );
        const itemParts = partitions.filter(
          (p) => (p.table_fqn || '').toUpperCase() === (selectedBoardItem.fqn || '').toUpperCase(),
        );
        const objType = (compatObj?.object_type || 'table').toUpperCase();
        const srcRows = compatObj?.source_schema?.row_count ?? compatObj?.row_count ?? null;
        const loadedRows = itemParts.reduce(
          (acc, p) => (p.status === 'LOADED' ? acc + (p.row_count || 0) : acc),
          0,
        );
        const strategy = itemParts[0]?.strategy || (objType === 'TABLE' ? 'DIRECT_EXTRACT' : 'DDL_APPLY');
        const partError = itemParts.find((p) => p.error_message)?.error_message;
        const statusPillVariant =
          selectedBoardItem.status === 'Completed'
            ? 'success'
            : selectedBoardItem.status === 'Failed'
              ? 'error'
              : selectedBoardItem.status === 'Blocked'
                ? 'purple'
                : selectedBoardItem.status === 'Running'
                  ? 'info'
                  : 'neutral';

        return (
          <div
            onClick={() => setSelectedBoardItem(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.28)',
              zIndex: 1200,
              display: 'flex',
              justifyContent: 'flex-end',
            }}
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 540,
                maxWidth: '94vw',
                height: '100vh',
                background: '#ffffff',
                boxShadow: '-8px 0 30px rgba(15, 23, 42, 0.16)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {/* Drawer Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid var(--color-border-light)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span
                    className="wp-mono"
                    style={{ fontWeight: 700, fontSize: '0.95rem', wordBreak: 'break-all' }}
                  >
                    {selectedBoardItem.fqn}
                  </span>
                  <StatusPill variant={statusPillVariant} dot>
                    {selectedBoardItem.status}
                  </StatusPill>
                </div>
                <button
                  type="button"
                  className="wp-btn wp-btn--ghost wp-btn--sm"
                  onClick={() => setSelectedBoardItem(null)}
                  aria-label="Close object details"
                >
                  ✕
                </button>
              </div>

              {/* Drawer Sub-tabs */}
              <div
                style={{
                  display: 'flex',
                  gap: 18,
                  padding: '0 20px',
                  borderBottom: '1px solid var(--color-border-light)',
                }}
              >
                {[
                  { id: 'overview', label: 'Overview' },
                  ...(objType === 'TABLE' ? [{ id: 'partitions', label: `Files / Partitions (${itemParts.length})` }] : []),
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      borderBottom: drawerTab === t.id ? '2px solid #0f172a' : '2px solid transparent',
                      padding: '10px 2px',
                      fontSize: '0.82rem',
                      fontWeight: drawerTab === t.id ? 600 : 500,
                      color: drawerTab === t.id ? '#0f172a' : 'var(--color-text-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Drawer Body */}
              <div style={{ padding: 20, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
                {drawerTab === 'overview' ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      {[
                        { label: 'Type', value: objType },
                        { label: 'Wave', value: selectedBoardItem.waveLabel },
                        { label: 'Target', value: compatObj?.target_fqn || '—', mono: true },
                        { label: 'Phase / Status', value: selectedBoardItem.status },
                        ...(objType === 'TABLE'
                          ? [
                            {
                              label: 'Rows src / loaded',
                              value: `${srcRows != null ? Number(srcRows).toLocaleString() : '—'} / ${loadedRows > 0 ? loadedRows.toLocaleString() : '—'}`,
                            },
                            { label: 'Size', value: compatObj?.size_human || '—' },
                          ]
                          : []),
                        { label: 'Strategy', value: strategy.toUpperCase(), mono: true },
                      ].map((box) => (
                        <div
                          key={box.label}
                          style={{
                            border: '1px solid var(--color-border-light)',
                            borderRadius: 8,
                            padding: '10px 12px',
                            background: '#ffffff',
                          }}
                        >
                          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                            {box.label}
                          </div>
                          <div
                            className={box.mono ? 'wp-mono' : undefined}
                            style={{ fontSize: '0.8rem', fontWeight: 600, wordBreak: 'break-word' }}
                          >
                            {box.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div style={{ fontSize: '0.8rem' }}>
                      <strong>Depends on:</strong>{' '}
                      <span className="wp-mono" style={{ color: 'var(--color-text-secondary)' }}>
                        {(compatObj?.dependencies || []).length > 0 ? compatObj.dependencies.join(', ') : '—'}
                      </span>
                    </div>

                    {(partError || (compatObj?.warnings || []).length > 0) && (
                      <div className="wp-banner wp-banner--error" style={{ fontSize: '0.78rem' }}>
                        {partError || compatObj.warnings.join(' · ')}
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, marginBottom: 6 }}>
                          {migration.source} source
                        </div>
                        <pre
                          className="wp-mono"
                          style={{
                            margin: 0,
                            padding: 10,
                            borderRadius: 8,
                            border: '1px solid var(--color-border-light)',
                            background: '#f8fafc',
                            fontSize: '0.72rem',
                            overflowX: 'auto',
                            maxHeight: 220,
                          }}
                        >
                          {buildSourceDdl(compatObj)}
                        </pre>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, marginBottom: 6 }}>
                          {migration.destination} target
                        </div>
                        <pre
                          className="wp-mono"
                          style={{
                            margin: 0,
                            padding: 10,
                            borderRadius: 8,
                            border: '1px solid var(--color-border-light)',
                            background: '#f8fafc',
                            fontSize: '0.72rem',
                            overflowX: 'auto',
                            maxHeight: 220,
                          }}
                        >
                          {buildTargetDdl(compatObj, migration?.destination_type)}
                        </pre>
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {itemParts.length === 0 ? (
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                        No partition manifests recorded yet for this table.
                      </div>
                    ) : (
                      itemParts.map((p) => (
                        <div
                          key={p.id}
                          style={{
                            border: '1px solid var(--color-border-light)',
                            borderRadius: 8,
                            padding: '10px 12px',
                            fontSize: '0.78rem',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <strong>Partition #{p.partition_index}</strong>
                            <StatusPill variant={getMigrationStatusVariant(p.status)} dot>{p.status}</StatusPill>
                          </div>
                          <div style={{ color: 'var(--color-text-secondary)' }}>
                            Rows: <strong>{(p.row_count || 0).toLocaleString()}</strong>
                          </div>
                          {p.staging_uri && (
                            <div className="wp-mono" style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: 4, wordBreak: 'break-all' }}>
                              {p.staging_uri}
                            </div>
                          )}
                          {p.error_message && (
                            <div style={{ color: 'var(--color-error)', marginTop: 4 }}>{p.error_message}</div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>
        );
      })()}
    </div>
  );
}
