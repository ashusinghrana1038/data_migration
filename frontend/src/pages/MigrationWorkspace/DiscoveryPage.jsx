import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { BouncingLoader } from '../../shared/components/BouncingLoader';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepGuideBanner } from '../../shared/components/StepJourneyChrome';
import { DependencyGraphView } from './DependencyGraphView';

function getTableKey(table) {
  return table?.fqn || table?.name || table?.table_name || '';
}

function getTableLabel(table) {
  if (table?.name || table?.table_name) {
    return table.name || table.table_name;
  }
  if (table?.fqn) {
    const parts = table.fqn.split('.');
    return parts.length >= 2 ? parts.slice(-2).join('.') : table.fqn;
  }
  return 'Unnamed table';
}

export function DiscoveryPage({ migration, initialTab = 'run', onNavigate, onRefresh }) {
  const [tab, setTab] = useState(initialTab);
  const [snapshots, setSnapshots] = useState([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');
  const [objectSubTab, setObjectSubTab] = useState('tables');
  const [objectTypeFilter, setObjectTypeFilter] = useState('ALL');
  const [objectSearch, setObjectSearch] = useState('');
  const [expandedObjFqn, setExpandedObjFqn] = useState('');
  const [discoveryLogs, setDiscoveryLogs] = useState([]);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const { enqueueSnackbar, withLoader } = useUI();

  const migrationId = migration?.id;

  const loadDiscovery = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [snaps, allLogs] = await Promise.all([
        migrationApi.getDiscovery(migrationId, { skipLoader: true }),
        migrationApi.getExecutionLogs(migrationId, { skipLoader: true }).catch(() => []),
      ]);
      const list = Array.isArray(snaps) ? snaps : [];
      setSnapshots(list);
      setDiscoveryLogs((Array.isArray(allLogs) ? allLogs : []).filter((l) => l.step === 2));
      const src = list.find((s) => s.side === 'source') || list[0];
      const tables = src?.raw_metadata?.tables || [];
      if (tables.length > 0) {
        setSelectedTableKey((prev) =>
          prev && tables.some((t) => getTableKey(t) === prev) ? prev : getTableKey(tables[0]),
        );
      }
    } catch {
      setSnapshots([]);
    } finally {
      setIsLoadingInitial(false);
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadDiscovery();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDiscovery]);

  useEffect(() => {
    if (!isDiscovering || !migrationId) return undefined;
    const timer = setInterval(() => {
      migrationApi
        .getExecutionLogs(migrationId, { skipLoader: true })
        .then((allLogs) => {
          setDiscoveryLogs((Array.isArray(allLogs) ? allLogs : []).filter((l) => l.step === 2));
        })
        .catch(() => {});
    }, 1200);
    return () => clearInterval(timer);
  }, [isDiscovering, migrationId]);

  const sourceSnap = snapshots.find((s) => s.side === 'source');

  const rawTables = sourceSnap?.raw_metadata?.tables || [];
  const rawViews = sourceSnap?.raw_metadata?.views || [];
  const rawCodeObjects = sourceSnap?.raw_metadata?.code_objects || [];
  const objectTypeCounts = rawCodeObjects.reduce((acc, obj) => {
    const t = (obj.object_type || 'other').toLowerCase();
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});
  const totalCols = rawTables.reduce((acc, t) => acc + (t.columns?.length || 0), 0);

  const allNonTableObjects = useMemo(() => {
    const views = rawViews.map((v) => ({
      object_type: 'view',
      fqn: v.fqn || `${v.schema_name || ''}.${v.name || v.view_name || ''}`,
      sql: v.definition || v.sql || '',
      raw: v,
    }));
    const others = rawCodeObjects.map((o) => ({
      object_type: (o.object_type || 'other').toLowerCase(),
      fqn: o.fqn || o.name || '',
      sql: o.raw?.body || o.raw?.definition || o.raw?.sql || '',
      raw: o.raw || o,
    }));
    return [...views, ...others];
  }, [rawViews, rawCodeObjects]);

  const filteredNonTableObjects = useMemo(() => {
    const q = objectSearch.trim().toLowerCase();
    return allNonTableObjects.filter((o) => {
      if (objectTypeFilter !== 'ALL' && o.object_type !== objectTypeFilter) return false;
      if (q && !o.fqn.toLowerCase().includes(q) && !o.object_type.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allNonTableObjects, objectTypeFilter, objectSearch]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const selectedTable =
    rawTables.find((t) => getTableKey(t) === selectedTableKey) || rawTables[0] || null;

  const handleTriggerDiscovery = async () => {
    if (isDiscovering) return;
    setIsDiscovering(true);
    try {
      await withLoader(async () => {
        const res = await migrationApi.triggerDiscovery(migration.id);
        enqueueSnackbar(res.message || 'Discovery completed.', { variant: 'success' });
        await loadDiscovery();
        if (onRefresh) await onRefresh();
      }, 'Running discovery...');
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Discovery failed.'), { variant: 'error' });
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleExportSnapshot = () => {
    const blob = new Blob([JSON.stringify(snapshots, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${migration.shortId}-discovery.json`;
    a.click();
    URL.revokeObjectURL(url);
    enqueueSnackbar('Discovery snapshot exported.', { variant: 'info' });
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 2 OF 9 · DISCOVERY</span>
          </div>
          <h1 className="wp-page-title">{tab === 'run' ? 'Discovery' : 'Catalog explorer'}</h1>
          <p className="wp-page-subtitle">
            Connectors read metadata from both systems and store it as discovery snapshots. No data rows are read.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={handleTriggerDiscovery} disabled={isDiscovering}>
            {isDiscovering ? 'Discovering...' : snapshots.length > 0 ? 'Re-run discovery' : 'Run discovery'}
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('analyze')}>
            Continue to Mappings
          </button>
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 2 · Discovery"
        prerequisites="Source and destination connections configured in Step 1."
        nextAction="Click Run discovery to snapshot tables, views, procedures, functions, and dependencies, then continue to Mappings (AutoMapper)."
      />

      <div className="wp-grid-4" style={{ marginBottom: 14 }}>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Tables</div>
          <div className="wp-kpi-value">{rawTables.length}</div>
          <div className="wp-kpi-sub">{totalCols} columns</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Views</div>
          <div className="wp-kpi-value">{rawViews.length}</div>
          <div className="wp-kpi-sub">SQL views discovered</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Procedures & Functions</div>
          <div className="wp-kpi-value">{(objectTypeCounts.procedure || 0) + (objectTypeCounts.function || 0)}</div>
          <div className="wp-kpi-sub">
            {objectTypeCounts.procedure || 0} procs · {objectTypeCounts.function || 0} UDFs
          </div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Keys & Objects</div>
          <div className="wp-kpi-value">
            {rawCodeObjects.length - (objectTypeCounts.procedure || 0) - (objectTypeCounts.function || 0)}
          </div>
          <div className="wp-kpi-sub">
            {objectTypeCounts.primary_key || 0} PK · {objectTypeCounts.foreign_key || 0} FK · Streams, Tasks, Sequences
          </div>
        </div>
      </div>

      <div className="wp-tabs">
        <button type="button" className={`wp-tab ${tab === 'run' ? 'is-active' : ''}`} onClick={() => setTab('run')}>
          Discovery run
        </button>
        <button type="button" className={`wp-tab ${tab === 'catalog' ? 'is-active' : ''}`} onClick={() => setTab('catalog')}>
          Discovered objects ({rawTables.length + allNonTableObjects.length})
        </button>
        <button type="button" className={`wp-tab ${tab === 'dependencies' ? 'is-active' : ''}`} onClick={() => setTab('dependencies')}>
          Dependency graph
        </button>
      </div>

      {tab === 'run' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="wp-grid-2">
            <section className="wp-card">
              <div className="wp-card-header">
                <div>
                  <h2 className="wp-card-title">Source ({migration.source})</h2>
                  <p className="wp-card-subtitle">
                    {sourceSnap?.captured_at
                      ? `Captured ${new Date(sourceSnap.captured_at).toLocaleString()}`
                      : 'Not captured yet'}
                  </p>
                </div>
                {isDiscovering ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <BouncingLoader size="sm" label="Running discovery" />
                    <StatusPill variant="info">Discovering</StatusPill>
                  </span>
                ) : (
                  <StatusPill variant={sourceSnap ? 'success' : 'neutral'} dot>
                    {sourceSnap ? 'Captured' : 'Pending'}
                  </StatusPill>
                )}
              </div>
              <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Tables discovered</span>
                  <strong>{rawTables.length}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Columns discovered</span>
                  <strong>{totalCols}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Views discovered</span>
                  <strong>{rawViews.length}</strong>
                </div>
                {['procedure', 'function', 'primary_key', 'foreign_key', 'stream', 'task', 'sequence', 'stage', 'tag', 'file_format', 'pipe'].map((t) =>
                  objectTypeCounts[t] ? (
                    <div key={t} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ textTransform: 'capitalize' }}>{t.replace('_', ' ')}s discovered</span>
                      <strong>{objectTypeCounts[t]}</strong>
                    </div>
                  ) : null,
                )}
              </div>
            </section>
          </div>

          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">Snapshot summary</h2>
              <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={handleExportSnapshot}>
                Export JSON
              </button>
            </div>
            {isLoadingInitial && snapshots.length === 0 ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.8375rem', color: 'var(--color-text-muted)' }}>
                <BouncingLoader size="sm" label="Loading discovery snapshots" />
                <span>Loading discovery snapshots…</span>
              </div>
            ) : snapshots.length === 0 ? (
              <p style={{ fontSize: '0.8375rem', color: 'var(--color-text-muted)' }}>
                No discovery snapshot found yet. Click <strong>Run discovery</strong> above.
              </p>
            ) : (
              <button type="button" className="wp-btn wp-btn--secondary" onClick={() => setTab('catalog')}>
                Browse {rawTables.length} discovered tables & {allNonTableObjects.length} other objects →
              </button>
            )}
          </section>

          <section className="wp-card">
            <div className="wp-card-header">
              <div>
                <h2 className="wp-card-title">Discovery logs</h2>
                <p className="wp-card-subtitle" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {isDiscovering ? (
                    <>
                      <BouncingLoader size="sm" label="Streaming discovery progress" />
                      <span>Streaming live discovery progress...</span>
                    </>
                  ) : (
                    `${discoveryLogs.length} discovery log entries`
                  )}
                </p>
              </div>
              <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={loadDiscovery}>
                Refresh logs
              </button>
            </div>
            {discoveryLogs.length === 0 ? (
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                No discovery logs recorded yet. Click <strong>Run discovery</strong> to start.
              </div>
            ) : (
              <pre className="wp-code-block" style={{ fontSize: '0.74rem', maxHeight: 200 }}>
                {discoveryLogs
                  .map((l) => `[${new Date(l.created_at).toLocaleTimeString()}] [${l.level}] ${l.message}`)
                  .join('\n')}
              </pre>
            )}
          </section>
        </div>
      ) : tab === 'dependencies' ? (
        <DependencyGraphView migration={migration} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="wp-filter-pills">
            <button
              type="button"
              className={`wp-filter-pill ${objectSubTab === 'tables' ? 'is-active' : ''}`}
              onClick={() => setObjectSubTab('tables')}
            >
              Tables ({rawTables.length})
            </button>
            <button
              type="button"
              className={`wp-filter-pill ${objectSubTab === 'other' ? 'is-active' : ''}`}
              onClick={() => setObjectSubTab('other')}
            >
              Objects ({allNonTableObjects.length})
            </button>
          </div>

          {objectSubTab === 'tables' ? (
            <div style={{ display: 'grid', gridTemplateColumns: '250px minmax(0, 1fr)', gap: 18, alignItems: 'start' }}>
              <section className="wp-card">
                <h2 className="wp-card-title" style={{ marginBottom: 12 }}>{migration.sourceDb || 'Tables'}</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {rawTables.length === 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>No tables discovered</span>
                  ) : (
                    rawTables.map((t) => {
                      const key = getTableKey(t);
                      const label = getTableLabel(t);
                      const active = getTableKey(selectedTable) === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          title={key}
                          onClick={() => setSelectedTableKey(key)}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            width: '100%',
                            padding: '7px 10px',
                            border: 'none',
                            borderRadius: 'var(--radius-md)',
                            background: active ? '#eef2ff' : 'transparent',
                            color: active ? 'var(--color-brand-primary)' : 'var(--color-text-primary)',
                            fontWeight: active ? 600 : 400,
                            fontSize: '0.8125rem',
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <span
                            className="wp-mono"
                            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {label}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', flexShrink: 0 }}>
                            {t.row_count != null ? `${t.row_count} rows` : '—'}
                            {t.bytes != null ? ` · ${t.bytes >= 1048576 ? `${(t.bytes / 1048576).toFixed(1)} MB` : t.bytes >= 1024 ? `${(t.bytes / 1024).toFixed(1)} KB` : `${t.bytes} B`}` : ''}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              <section className="wp-card wp-card--flush">
                {selectedTable ? (
                  <>
                    <div className="wp-card-header" style={{ padding: '16px 20px', marginBottom: 0 }}>
                      <div>
                        <h2 className="wp-card-title wp-mono">{getTableKey(selectedTable)}</h2>
                        <p className="wp-card-subtitle">
                          {selectedTable.row_count ?? 0} rows · {(selectedTable.columns || []).length} columns
                          {selectedTable.bytes != null ? ` · ${selectedTable.bytes >= 1048576 ? `${(selectedTable.bytes / 1048576).toFixed(1)} MB` : selectedTable.bytes >= 1024 ? `${(selectedTable.bytes / 1024).toFixed(1)} KB` : `${selectedTable.bytes} B`}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="wp-table-wrap">
                      <table className="wp-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Column</th>
                            <th>Native type</th>
                            <th>Nullable</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(selectedTable.columns || []).map((col, idx) => (
                            <tr key={col.name || idx}>
                              <td style={{ color: 'var(--color-text-muted)' }}>{idx + 1}</td>
                              <td className="wp-mono" style={{ fontWeight: 600 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  {col.name}
                                  {col.is_primary_key && <StatusPill variant="info">PK</StatusPill>}
                                  {col.is_foreign_key && <StatusPill variant="purple">FK</StatusPill>}
                                </span>
                              </td>
                              <td className="wp-mono">{col.data_type || col.type}</td>
                              <td>{col.nullable === false ? 'No' : 'Yes'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: 24, fontSize: '0.8375rem', color: 'var(--color-text-muted)' }}>
                    Select a table from the left panel to inspect discovered column metadata.
                  </div>
                )}
              </section>
            </div>
          ) : (
            <section className="wp-card wp-card--flush">
              <div className="wp-card-header" style={{ padding: '14px 20px', marginBottom: 0, flexWrap: 'wrap', gap: 10 }}>
                <h2 className="wp-card-title">Objects</h2>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select
                    className="wp-select"
                    style={{ width: 170, height: 32 }}
                    value={objectTypeFilter}
                    onChange={(e) => setObjectTypeFilter(e.target.value)}
                  >
                    <option value="ALL">All types</option>
                    {Array.from(new Set(allNonTableObjects.map((o) => o.object_type))).map((t) => (
                      <option key={t} value={t}>{t.toUpperCase()}</option>
                    ))}
                  </select>
                  <input
                    className="wp-input"
                    style={{ width: 200, height: 32 }}
                    placeholder="Find object..."
                    value={objectSearch}
                    onChange={(e) => setObjectSearch(e.target.value)}
                  />
                </div>
              </div>
              <div className="wp-table-wrap">
                <table className="wp-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Source FQN</th>
                      <th>Definition</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredNonTableObjects.length === 0 ? (
                      <tr>
                        <td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                          No non-table objects match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredNonTableObjects.map((obj) => {
                        const isOpen = expandedObjFqn === obj.fqn;
                        return (
                          <tr key={`${obj.object_type}-${obj.fqn}`}>
                            <td><StatusPill variant="neutral">{obj.object_type}</StatusPill></td>
                            <td className="wp-mono" style={{ fontWeight: 600 }}>{obj.fqn}</td>
                            <td>
                              {obj.sql ? (
                                <div>
                                  <button
                                    type="button"
                                    className="wp-btn wp-btn--secondary wp-btn--sm"
                                    onClick={() => setExpandedObjFqn(isOpen ? '' : obj.fqn)}
                                  >
                                    {isOpen ? 'Hide SQL' : 'View SQL'}
                                  </button>
                                  {isOpen && (
                                    <pre className="wp-code-block" style={{ marginTop: 8, maxHeight: 160 }}>
                                      {obj.sql}
                                    </pre>
                                  )}
                                </div>
                              ) : (
                                <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>Metadata only</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      <JourneyFooter
        prev={{ id: 'configure', label: '1. Configure' }}
        currentLabel="Step 2 · Discovery"
        next={{ id: 'analyze', label: '3. Mappings' }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
