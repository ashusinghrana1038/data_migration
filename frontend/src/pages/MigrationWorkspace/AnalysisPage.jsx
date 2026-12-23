import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { BouncingLoader } from '../../shared/components/BouncingLoader';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepGuideBanner } from '../../shared/components/StepJourneyChrome';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

function getConfidenceColor(pct) {
  if (pct >= 85) return '#0f766e';
  if (pct >= 65) return '#b45309';
  return '#dc2626';
}

function getSizeClassVariant(sizeClass) {
  const s = (sizeClass || '').toUpperCase();
  if (s === 'VERY_LARGE') return 'error';
  if (s === 'LARGE') return 'warning';
  if (s === 'MEDIUM') return 'info';
  return 'neutral';
}

function getWireStyle(status, overridden) {
  if (overridden) return { color: '#3b0764', borderStyle: 'solid' };
  const s = (status || '').toLowerCase();
  if (s === 'exact') return { color: '#0f766e', borderStyle: 'solid' };
  if (s === 'converted') return { color: '#b45309', borderStyle: 'dashed' };
  return { color: '#dc2626', borderStyle: 'dotted' };
}

export function AnalysisPage({ migration, onNavigate, onRefresh }) {
  const [tab, setTab] = useState('mappings');
  const [mappingView, setMappingView] = useState('canvas');
  const [compatObjects, setCompatObjects] = useState([]);
  const [dqRules, setDqRules] = useState([]);
  const [dqTable, setDqTable] = useState('');
  const [dqCol, setDqCol] = useState('');
  const [dqType, setDqType] = useState('NOT_NULL');
  const [dqParam, setDqParam] = useState('');

  const [selectedCompatId, setSelectedCompatId] = useState(null);
  const [selectedColIdx, setSelectedColIdx] = useState(null);
  const [targetFqnInput, setTargetFqnInput] = useState('');
  const [draftColumns, setDraftColumns] = useState([]);
  const [hasColEdits, setHasColEdits] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [isStreamingMappings, setIsStreamingMappings] = useState(false);

  const { enqueueSnackbar, showLoader, hideLoader } = useUI();

  const migrationId = migration?.id;

  useEffect(() => {
    setSelectedColIdx(null);
  }, [selectedCompatId]);

  const loadAnalysis = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [compat, rules] = await Promise.all([
        migrationApi.getCompatibility(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.listQualityRules(migrationId, { skipLoader: true }).catch(() => []),
      ]);
      const cList = Array.isArray(compat) ? compat : [];
      setCompatObjects(cList);
      setDqRules(Array.isArray(rules) ? rules : []);
      const tbls = cList.filter((c) => c.object_type === 'table');
      if (tbls.length > 0) {
        setSelectedCompatId((prev) => (prev && tbls.some((c) => c.id === prev) ? prev : tbls[0].id));
        setDqTable((prev) => prev || tbls[0].source_fqn);
      }
    } catch {
      // ignore
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadAnalysis();
    }, 0);
    return () => clearTimeout(id);
  }, [loadAnalysis]);

  // Mappings page displays Tables ONLY (per reference layout)
  const tableObjects = useMemo(
    () => compatObjects.filter((c) => c.object_type === 'table'),
    [compatObjects],
  );

  const filteredTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    if (!q) return tableObjects;
    return tableObjects.filter(
      (c) =>
        (c.source_fqn || '').toLowerCase().includes(q) ||
        (c.target_fqn || '').toLowerCase().includes(q),
    );
  }, [tableObjects, tableSearch]);

  const selectedCompat =
    filteredTables.find((c) => c.id === selectedCompatId) || filteredTables[0] || null;

  useEffect(() => {
    if (!selectedCompat) {
      setTargetFqnInput('');
      setDraftColumns([]);
      setHasColEdits(false);
      return;
    }
    setTargetFqnInput(selectedCompat.target_fqn || '');
    setDraftColumns(
      (selectedCompat.target_schema?.columns || []).map((col) => ({
        ...col,
        target_name: col.target_name || col.name?.toLowerCase() || '',
      })),
    );
    setHasColEdits(false);
  }, [selectedCompat?.id, selectedCompat?.target_schema]);

  const columnRows = useMemo(() => {
    const rows = [];
    tableObjects.forEach((obj) => {
      const cols = obj.target_schema?.columns || [];
      cols.forEach((col) => {
        rows.push({
          objectFqn: obj.source_fqn,
          ...col,
        });
      });
    });
    return rows;
  }, [tableObjects]);

  const exactColCount = useMemo(
    () => columnRows.filter((c) => (c.compatibility_status || '').toLowerCase() === 'exact').length,
    [columnRows],
  );
  const convertedColCount = useMemo(
    () => columnRows.filter((c) => (c.compatibility_status || '').toLowerCase() === 'converted').length,
    [columnRows],
  );
  const manualColCount = useMemo(
    () =>
      columnRows.filter(
        (c) => !['exact', 'converted'].includes((c.compatibility_status || '').toLowerCase()),
      ).length,
    [columnRows],
  );

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const handleToggleExclude = async (obj) => {
    try {
      const updated = await migrationApi.overrideCanonicalObject(migration.id, obj.id, {
        excluded: !obj.excluded,
      });
      setCompatObjects((prev) =>
        prev.map((c) => (c.id === obj.id ? { ...c, excluded: updated.excluded } : c)),
      );
      enqueueSnackbar(
        updated.excluded ? `Excluded ${obj.source_fqn}` : `Included ${obj.source_fqn}`,
        { variant: updated.excluded ? 'warning' : 'success' },
      );
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to update table.'), { variant: 'error' });
    }
  };

  const handleSaveOverrides = async () => {
    if (!selectedCompat) return;
    try {
      const updated = await migrationApi.overrideCanonicalObject(migration.id, selectedCompat.id, {
        target_fqn: targetFqnInput.trim() || selectedCompat.target_fqn,
        target_schema: { ...(selectedCompat.target_schema || {}), columns: draftColumns },
      });
      setCompatObjects((prev) =>
        prev.map((c) =>
          c.id === selectedCompat.id
            ? {
              ...c,
              target_fqn: updated.target_fqn,
              target_schema: updated.target_schema || c.target_schema,
            }
            : c,
        ),
      );
      setHasColEdits(false);
      enqueueSnackbar('Column mapping overrides saved.', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to save mapping overrides.'), { variant: 'error' });
    }
  };

  const handleRecommendMappings = async () => {
    if (isStreamingMappings) return;
    let firstMappingReceived = false;
    setIsStreamingMappings(true);
    showLoader('Running AutoMapper agent...');
    try {
      const res = await migrationApi.streamRecommendMappings(migration.id, {
        onMessage: (msg) => {
          if (msg?.event !== 'mapping_generated') return;
          const streamedTable = {
            id: msg.id || `ws:${msg.source_fqn}`,
            object_type: msg.object_type || 'table',
            source_fqn: msg.source_fqn,
            target_fqn: msg.target_fqn,
            row_count: msg.row_count ?? msg.target_schema?.row_count ?? null,
            size_bytes: msg.size_bytes ?? null,
            size_human: msg.size_human ?? null,
            size_class: msg.size_class ?? null,
            target_schema: msg.target_schema || {
              columns: (msg.columns || []).map((c) => ({
                ...c,
                confidence_reason: c.confidence_reason ?? c.reasoning,
              })),
              confidence: msg.confidence,
              table_reasoning: msg.table_reasoning,
            },
            compatibility_status: msg.compatibility_status,
            warnings: msg.warnings || [],
            excluded: Boolean(msg.excluded),
          };

          if (!firstMappingReceived) {
            firstMappingReceived = true;
            hideLoader();
            setCompatObjects((prev) => [
              ...prev.filter((o) => o.object_type !== 'table'),
              streamedTable,
            ]);
            setSelectedCompatId(streamedTable.id);
            setDqTable((prev) => prev || streamedTable.source_fqn);
          } else {
            setCompatObjects((prev) => {
              const idx = prev.findIndex(
                (o) =>
                  o.object_type === 'table' &&
                  (o.id === streamedTable.id || o.source_fqn === streamedTable.source_fqn),
              );
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = streamedTable;
                return next;
              }
              return [...prev, streamedTable];
            });
          }
        },
      });
      await loadAnalysis();
      if (onRefresh) await onRefresh();
      enqueueSnackbar(
        `AutoMapper mapped ${res.tables_mapped ?? 0} tables.`,
        { variant: 'success' },
      );
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to run AutoMapper.'), { variant: 'error' });
    } finally {
      if (!firstMappingReceived) {
        hideLoader();
      }
      setIsStreamingMappings(false);
    }
  };

  const handleGeneratePlan = async () => {
    try {
      const res = await migrationApi.generatePlan(migration.id);
      enqueueSnackbar(res.message || 'Execution plan & waves generated.', { variant: 'success' });
      if (onRefresh) await onRefresh();
      onNavigate('plan');
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to generate plan.'), { variant: 'error' });
    }
  };

  const handleSuggestDqRules = async () => {
    try {
      const res = await migrationApi.suggestQualityRules(migration.id);
      setDqRules(res.rules || []);
      enqueueSnackbar(`Suggested ${res.suggested_count} Data Quality rule(s).`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to suggest DQ rules.'), { variant: 'error' });
    }
  };

  const handleAddDqRule = async () => {
    if (!dqTable.trim() || !dqCol.trim()) return;
    try {
      const params =
        dqType === 'REGEX'
          ? { pattern: dqParam.trim() }
          : dqType === 'RANGE'
            ? { min: Number(dqParam || 0) }
            : dqType === 'ALLOWED_VALUES'
              ? { values: dqParam.split(',').map((s) => s.trim()).filter(Boolean) }
              : {};
      const created = await migrationApi.createQualityRule(migration.id, {
        table_fqn: dqTable.trim(),
        column_name: dqCol.trim(),
        rule_type: dqType,
        params,
        action: 'QUARANTINE',
      });
      setDqRules((prev) => [...prev, created]);
      setDqCol('');
      setDqParam('');
      enqueueSnackbar('Data Quality rule added.', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to add DQ rule.'), { variant: 'error' });
    }
  };

  const handleDeleteDqRule = async (ruleId) => {
    try {
      await migrationApi.deleteQualityRule(migration.id, ruleId);
      setDqRules((prev) => prev.filter((r) => r.id !== ruleId));
      enqueueSnackbar('Rule deleted.', { variant: 'info' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to delete rule.'), { variant: 'error' });
    }
  };

  const updateDraftColumn = (idx, patch) => {
    setDraftColumns((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...patch, overridden: true } : c)),
    );
    setHasColEdits(true);
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 3 OF 9 · MAPPINGS</span>
          </div>
          <h1 className="wp-page-title">Mappings</h1>
          <p className="wp-page-subtitle">
            Map source tables and columns to destination tables using the AutoMapper AI agent.
          </p>
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            disabled={isStreamingMappings}
            onClick={handleRecommendMappings}
          >
            {isStreamingMappings
              ? 'Running AutoMapper...'
              : tableObjects.length > 0
                ? 'Re-run AutoMapper'
                : 'Run AutoMapper'}
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('quality')}>
            Continue to Data Quality Rules
          </button>
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 3 · Mappings"
        prerequisites="Discovery snapshot completed in Step 2."
        nextAction="Click Run AutoMapper to map columns with the AI agent, inspect table sizes and column mappings, then configure optional Data Quality Rules or continue to Plan & waves."
      />

      {tableObjects.length === 0 && (
        <section
          className="wp-card"
          style={{
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
          }}
        >
          <div>
            <h2 className="wp-card-title" style={{ marginBottom: 4 }}>Ready to run AutoMapper</h2>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              AutoMapper maps source tables and columns, and prepares views, procedures, and functions for deployment.
            </p>
          </div>
          <button
            type="button"
            className="wp-btn wp-btn--primary"
            disabled={isStreamingMappings}
            onClick={handleRecommendMappings}
          >
            {isStreamingMappings ? 'Running AutoMapper...' : 'Run AutoMapper'}
          </button>
        </section>
      )}

      <div className="wp-tabs">
        {[
          { id: 'mappings', label: `Tables (${tableObjects.length})` },
          { id: 'types', label: `All columns (${columnRows.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`wp-tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'mappings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="wp-grid-4">
            <div className="wp-kpi-card">
              <div className="wp-kpi-label" style={{ color: 'var(--color-success)', fontWeight: 700 }}>Exact Mappings</div>
              <div className="wp-kpi-value">{exactColCount}</div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label" style={{ color: 'var(--color-warning)', fontWeight: 700 }}>Converted Mappings</div>
              <div className="wp-kpi-value">{convertedColCount}</div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label" style={{ color: 'var(--color-error)', fontWeight: 700 }}>Unsupported Mappings</div>
              <div className="wp-kpi-value">{manualColCount}</div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label" style={{ fontWeight: 700 }}>Tables Mapped</div>
              <div className="wp-kpi-value">{tableObjects.length}</div>
            </div>
          </div>

          {/* Tables List */}
          <section className="wp-card wp-card--flush">
            <div
              className="wp-card-header"
              style={{ padding: '14px 20px', marginBottom: 0, flexWrap: 'wrap', gap: 12 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap'}}>
                <h2 className="wp-card-title" style={{ margin: 0 }}>Tables</h2>
                <input
                  className="wp-input"
                  style={{ width: 220, height: 30, fontSize: '0.8rem' }}
                  placeholder="Filter tables..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                />
                <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                  {filteredTables.length} of {tableObjects.length}
                </span>
                {isStreamingMappings && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--color-brand-primary)', fontWeight: 500 }}>
                    <BouncingLoader size="sm" label="Streaming mappings" />
                    Generating mappings…
                  </span>
                )}
              </div>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Source table</th>
                    <th>Target</th>
                    <th>Size</th>
                    <th>Confidence</th>
                    <th>Lowest</th>
                    <th>Columns</th>
                    <th>Review</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredTables.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                        {tableObjects.length === 0
                          ? 'No tables mapped yet. Click Run AutoMapper above to map discovered tables.'
                          : 'No tables match this filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTables.map((obj) => {
                      const cols = obj.target_schema?.columns || [];
                      const avgConf =
                        obj.target_schema?.confidence != null
                          ? Math.round(obj.target_schema.confidence * 100)
                          : cols.length > 0
                            ? Math.round(
                              (cols.reduce((s, c) => s + (c.confidence ?? 0.95), 0) / cols.length) * 100,
                            )
                            : 95;
                      const lowestConf =
                        cols.length > 0
                          ? Math.round(Math.min(...cols.map((c) => (c.confidence ?? 0.95) * 100)))
                          : avgConf;
                      const exactCols = cols.filter((c) => c.compatibility_status === 'Exact').length;
                      const convCols = cols.filter((c) => c.compatibility_status === 'Converted').length;
                      const manualCols = cols.filter(
                        (c) => !['Exact', 'Converted'].includes(c.compatibility_status),
                      ).length;

                      return (
                        <tr
                          key={obj.id}
                          className={`is-clickable ${selectedCompat?.id === obj.id ? 'is-selected' : ''}`}
                          onClick={() => setSelectedCompatId(obj.id)}
                        >
                          <td className="wp-mono" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                            {obj.source_fqn}
                          </td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                            {obj.target_fqn}
                          </td>
                          <td>
                            {obj.size_human || obj.size_class || obj.row_count != null ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
                                  <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                                    {obj.size_human || '—'}
                                  </span>
                                </div>
                                {obj.row_count != null && (
                                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                                    {Number(obj.row_count).toLocaleString()} rows
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>—</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 110 }}>
                              <div
                                style={{
                                  width: 60,
                                  height: 6,
                                  borderRadius: 999,
                                  background: '#e2e8f0',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${avgConf}%`,
                                    height: '100%',
                                    background: getConfidenceColor(avgConf),
                                  }}
                                />
                              </div>
                              <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>{avgConf}%</span>
                            </div>
                          </td>
                          <td style={{ fontSize: '0.78rem', fontWeight: 600 }}>{lowestConf}%</td>
                          <td style={{ fontSize: '0.78rem', fontWeight: 600 }}>{cols.length}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'nowrap' }}>
                              {exactCols > 0 && <StatusPill variant="success">{exactCols} Exact</StatusPill>}
                              {convCols > 0 && <StatusPill variant="warning">{convCols} Converted</StatusPill>}
                              {manualCols > 0 && <StatusPill variant="error">{manualCols} Unsupported</StatusPill>}
                            </div>
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="wp-btn wp-btn--secondary wp-btn--sm"
                              onClick={() => handleToggleExclude(obj)}
                            >
                              {obj.excluded ? 'Include' : 'Exclude'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Column Mappings Section (with Datatype Knowledge Base bar + Canvas/List) */}
          {selectedCompat && (
            <section className="wp-card">
              <div style={{ marginBottom: 14 }}>
                <h2 className="wp-card-title" style={{ marginBottom: 4 }}>
                  Column mappings · <span className="wp-mono">{selectedCompat.source_fqn}</span>
                </h2>
                <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  <span>Source: <strong className="wp-mono">{selectedCompat.source_fqn}</strong></span>
                  <span>Target: <strong className="wp-mono">{targetFqnInput || selectedCompat.target_fqn}</strong></span>
                </div>
              </div>

              {/* Canvas / List toggle & Target FQN save */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  marginBottom: 14,
                }}
              >
                <div className="wp-filter-pills">
                  <button
                    type="button"
                    className={`wp-filter-pill ${mappingView === 'canvas' ? 'is-active' : ''}`}
                    onClick={() => setMappingView('canvas')}
                  >
                    Canvas
                  </button>
                  <button
                    type="button"
                    className={`wp-filter-pill ${mappingView === 'list' ? 'is-active' : ''}`}
                    onClick={() => setMappingView('list')}
                  >
                    List
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    aria-label="Target FQN"
                    className="wp-input wp-mono"
                    style={{ width: 'auto', minWidth: 390, height: 34, padding: '4px 10px', fontSize: '0.78rem' }}
                    value={targetFqnInput}
                    onChange={(e) => {
                      setTargetFqnInput(e.target.value);
                      setHasColEdits(true);
                    }}
                  />
                  <button
                    type="button"
                    className="wp-btn wp-btn--primary wp-btn--sm"
                    disabled={!hasColEdits && targetFqnInput === selectedCompat.target_fqn}
                    onClick={handleSaveOverrides}
                  >
                    Save overrides
                  </button>
                </div>
              </div>

              {mappingView === 'canvas' ? (
                <div>
                  {/* Legend */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 16,
                      fontSize: '0.75rem',
                      color: 'var(--color-text-secondary)',
                      marginBottom: 12,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 18, borderTop: '2px solid #0f766e' }} /> exact
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 18, borderTop: '2px solid #3b0764' }} /> overridden
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 18, borderTop: '2px dashed #b45309' }} /> converted
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 18, borderTop: '2px dotted #dc2626' }} /> unsupported
                    </span>
                  </div>

                  {/* Canvas Source / Target Headers */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 160px minmax(0, 1fr)',
                      gap: 8,
                      marginBottom: 10,
                      fontSize: '0.8rem',
                      fontWeight: 600,
                    }}
                  >
                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {migration.source}{' '}
                      <span className="wp-mono">{selectedCompat.source_fqn}</span>
                    </div>
                    <div />
                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {migration.destination}{' '}
                      <span className="wp-mono">{targetFqnInput || selectedCompat.target_fqn}</span>
                    </div>
                  </div>

                  {/* Canvas Column Wires */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {draftColumns.map((col, idx) => {
                      const confPct = Math.round((col.confidence ?? 0.95) * 100);
                      const wire = getWireStyle(col.compatibility_status, col.overridden);
                      const isRowSelected = selectedColIdx === idx;
                      const toggleRow = () => setSelectedColIdx(isRowSelected ? null : idx);

                      return (
                        <div
                          key={`${col.name}-${idx}`}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'minmax(0, 1fr) 160px minmax(0, 1fr)',
                            alignItems: 'center',
                          }}
                        >
                          {/* Source column card */}
                          <div
                            onClick={toggleRow}
                            style={{
                              border: isRowSelected ? `1.5px solid ${wire.color}` : '1px solid var(--color-border-light)',
                              borderRadius: 10,
                              padding: '8px 12px',
                              background: isRowSelected ? '#f8fafc' : '#ffffff',
                              boxShadow: isRowSelected ? '0 0 0 2px rgba(37,99,235,0.12)' : 'none',
                              cursor: 'pointer',
                              transition: 'border-color 0.15s, box-shadow 0.15s, background 0.15s',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="wp-mono" style={{ fontWeight: 600, fontSize: '0.82rem' }}>
                                {col.name}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.73rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
                              {col.source_type}
                              {col.nullable === false ? ' · NOT NULL' : ''}
                            </div>
                          </div>

                          {/* Center wire + confidence pill */}
                          <div
                            onClick={toggleRow}
                            style={{
                              position: 'relative',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              height: 28,
                              cursor: 'pointer',
                            }}
                          >
                            <div
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: '50%',
                                borderTop: `${isRowSelected ? '3px' : '2px'} ${wire.borderStyle} ${wire.color}`,
                              }}
                            />
                            <span
                              style={{
                                position: 'absolute',
                                left: -4,
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                background: wire.color,
                              }}
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleRow();
                              }}
                              style={{
                                position: 'relative',
                                zIndex: 1,
                                padding: '1px 10px',
                                borderRadius: 999,
                                border: `1.5px solid ${wire.color}`,
                                background: isRowSelected ? wire.color : '#ffffff',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                color: isRowSelected ? '#ffffff' : wire.color,
                                cursor: 'pointer',
                                boxShadow: isRowSelected ? '0 0 0 3px rgba(37,99,235,0.16)' : 'none',
                              }}
                            >
                              {confPct}%
                            </button>
                            <span
                              style={{
                                position: 'absolute',
                                right: -4,
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                border: `2px solid ${wire.color}`,
                                background: '#ffffff',
                              }}
                            />
                          </div>

                          {/* Target column card */}
                          <div
                            onClick={toggleRow}
                            style={{
                              border: isRowSelected ? `1.5px solid ${wire.color}` : '1px solid var(--color-border-light)',
                              borderRadius: 10,
                              padding: '8px 12px',
                              background: isRowSelected ? '#f8fafc' : '#ffffff',
                              boxShadow: isRowSelected ? '0 0 0 2px rgba(37,99,235,0.12)' : 'none',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 2,
                              transition: 'border-color 0.15s, box-shadow 0.15s, background 0.15s',
                            }}
                          >
                            <div
                              className="wp-mono"
                              style={{
                                fontSize: '0.82rem',
                                fontWeight: 600,
                                textDecoration: ((col.compatibility_status || '').toUpperCase() === 'UNSUPPORTED' || !col.target_type) ? 'line-through' : 'none',
                                color: ((col.compatibility_status || '').toUpperCase() === 'UNSUPPORTED' || !col.target_type) ? 'var(--color-text-muted)' : 'inherit',
                              }}
                            >
                              {col.target_name || ''}
                            </div>
                            {(col.compatibility_status || '').toUpperCase() === 'UNSUPPORTED' || !col.target_type ? (
                              <div style={{ fontSize: '0.73rem', color: 'var(--color-error)' }}>
                                No {migration.destination || 'Target'} Equivalent
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.73rem', color: 'var(--color-text-muted)' }}>
                                {col.target_type}
                                {col.nullable === false ? ' · NOT NULL' : ''}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {selectedColIdx !== null && draftColumns[selectedColIdx] && (() => {
                    const selCol = draftColumns[selectedColIdx];
                    const isUnsup = (selCol.compatibility_status || '').toUpperCase() === 'UNSUPPORTED' || !selCol.target_type;
                    const selConf = Math.round((selCol.confidence ?? (isUnsup ? 0 : 0.95)) * 100);
                    const whyText = selCol.unmapped_reason || selCol.confidence_reason || 'Mapped by AutoMapper AI Agent.';
                    const decisionText = selCol.overridden
                      ? 'Overridden manually in mapping editor'
                      : isUnsup
                        ? 'Unsupported — excluded from target DDL and execution'
                        : `Auto-mapped by AutoMapper Agent (confidence ${selConf}%)`;
                    return (
                      <div
                        style={{
                          position: 'relative',
                          marginTop: 16,
                          padding: '14px 40px 14px 16px',
                          borderRadius: 10,
                          border: '1px solid var(--color-border-light)',
                          background: '#f8fafc',
                        }}
                      >
                        <button
                          type="button"
                          className="wp-btn wp-btn--ghost wp-btn--sm"
                          onClick={() => setSelectedColIdx(null)}
                          aria-label="Close mapping details"
                          style={{ position: 'absolute', top: 10, right: 10 }}
                        >
                          ✕
                        </button>

                        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', rowGap: 8, columnGap: 12, fontSize: '0.8125rem', alignItems: 'center' }}>
                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Source</span>
                          <span className="wp-mono">
                            {migration.source} · {selCol.name} ({selCol.source_type}{selCol.nullable === false ? ' · NOT NULL' : ''})
                          </span>

                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Target</span>
                          <span className="wp-mono" style={{ color: isUnsup ? 'var(--color-error)' : 'inherit' }}>
                            {migration.destination} · {selCol.target_name} ({selCol.target_type || `No ${migration.destination || 'Target'} Equivalent`})
                          </span>

                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Type</span>
                          <div>
                            <StatusPill variant={getMigrationStatusVariant(selCol.overridden ? 'Overridden' : selCol.compatibility_status)} >
                              {selCol.overridden ? 'Overridden' : selCol.compatibility_status}
                            </StatusPill>
                          </div>

                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Confidence</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div
                              style={{
                                width: 45,
                                height: 7,
                                borderRadius: 999,
                                background: '#e2e8f0',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${selConf}%`,
                                  height: '100%',
                                  borderRadius: 999,
                                  background: getWireStyle(selCol.compatibility_status, selCol.overridden).color,
                                  transition: 'width 0.2s ease',
                                }}
                              />
                            </div>
                            <span style={{ fontWeight: 700 }}>{selConf}%</span>
                          </div>

                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Reason</span>
                          <span style={{ color: 'var(--color-text-primary)', lineHeight: 1.45 }}>{whyText}</span>

                          <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Decision</span>
                          <span style={{ color: 'var(--color-text-secondary)' }}>{decisionText}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="wp-table-wrap">
                  <table className="wp-table">
                    <thead>
                      <tr>
                        <th>Source column</th>
                        <th>Source type</th>
                        <th>Target column</th>
                        <th>Target type</th>
                        <th>Confidence</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftColumns.map((col, idx) => (
                        <tr key={`${col.name}-${idx}`}>
                          <td className="wp-mono" style={{ fontWeight: 600 }}>{col.name}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{col.source_type}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{col.target_name}</td>
                          <td className="wp-mono" style={{ fontSize: '0.76rem' }}>
                            {col.target_type || `No ${migration.destination || 'Target'} Equivalent`}
                          </td>
                          <td>{Math.round((col.confidence ?? 0.95) * 100)}%</td>
                          <td>
                            <StatusPill variant={getMigrationStatusVariant(col.compatibility_status)} dot>
                              {col.overridden ? 'Overridden' : col.compatibility_status}
                            </StatusPill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'types' && (
        <section className="wp-card wp-card--flush">
          <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
            <h2 className="wp-card-title">All mapped columns ({columnRows.length})</h2>
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Column</th>
                  <th>Source type</th>
                  <th>Canonical</th>
                  <th>Target type</th>
                  <th>Confidence</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {columnRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                      No mapped columns found.
                    </td>
                  </tr>
                ) : (
                  columnRows.map((col, idx) => (
                    <tr key={`${col.objectFqn}-${col.name}-${idx}`}>
                      <td className="wp-mono" style={{ fontSize: '0.74rem' }}>{col.objectFqn}</td>
                      <td className="wp-mono" style={{ fontWeight: 600 }}>{col.name}</td>
                      <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{col.source_type}</td>
                      <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{col.canonical_type}</td>
                      <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{col.target_type}</td>
                      <td>{col.confidence != null ? `${Math.round(col.confidence * 100)}%` : '—'}</td>
                      <td>
                        <StatusPill variant={getMigrationStatusVariant(col.compatibility_status)} dot>
                          {col.compatibility_status}
                        </StatusPill>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'quality' && (
        <section className="wp-card wp-card--flush">
          <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 className="wp-card-title">Data quality rules ({dqRules.length})</h2>
              <p className="wp-card-subtitle">
                Evaluated during PySpark execution; failing rows are isolated into the Quarantine Zone.
              </p>
            </div>
            <button type="button" className="wp-btn wp-btn--primary wp-btn--sm" onClick={handleSuggestDqRules}>
              Auto-suggest rules
            </button>
          </div>
          <div style={{ padding: '12px 20px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', background: '#f8fafc', borderBottom: '1px solid var(--color-border-light)' }}>
            <select className="wp-select" style={{ width: 250, height: 32, fontSize: '0.78rem' }} value={dqTable} onChange={(e) => setDqTable(e.target.value)}>
              {tableObjects.map((t) => (
                <option key={t.source_fqn} value={t.source_fqn}>{t.source_fqn}</option>
              ))}
            </select>
            <input className="wp-input wp-mono" style={{ width: 150, height: 32, fontSize: '0.78rem' }} placeholder="Column (e.g. EMAIL)" value={dqCol} onChange={(e) => setDqCol(e.target.value)} />
            <select className="wp-select" style={{ width: 155, height: 32, fontSize: '0.78rem' }} value={dqType} onChange={(e) => setDqType(e.target.value)}>
              <option value="NOT_NULL">NOT_NULL</option>
              <option value="REGEX">REGEX</option>
              <option value="RANGE">RANGE (min)</option>
              <option value="ALLOWED_VALUES">ALLOWED_VALUES</option>
            </select>
            {dqType !== 'NOT_NULL' && (
              <input className="wp-input wp-mono" style={{ width: 180, height: 32, fontSize: '0.78rem' }} placeholder={dqType === 'REGEX' ? 'Regex pattern' : dqType === 'RANGE' ? 'Min value' : 'A, B, C'} value={dqParam} onChange={(e) => setDqParam(e.target.value)} />
            )}
            <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" disabled={!dqTable || !dqCol.trim()} onClick={handleAddDqRule}>
              + Add rule
            </button>
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Column</th>
                  <th>Rule</th>
                  <th>Params</th>
                  <th>Action</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {dqRules.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                      No Data Quality rules yet. Click <strong>Auto-suggest rules</strong> or add one above.
                    </td>
                  </tr>
                ) : (
                  dqRules.map((r) => (
                    <tr key={r.id}>
                      <td className="wp-mono" style={{ fontWeight: 600 }}>{r.table_fqn}</td>
                      <td className="wp-mono">{r.column_name}</td>
                      <td><StatusPill variant="info">{r.rule_type}</StatusPill></td>
                      <td className="wp-mono" style={{ fontSize: '0.74rem' }}>{JSON.stringify(r.params || {})}</td>
                      <td><StatusPill variant="warning">{r.action}</StatusPill></td>
                      <td>
                        <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={() => handleDeleteDqRule(r.id)}>
                          Delete
                        </button>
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
        prev={{ id: 'discover', label: '2. Discovery' }}
        currentLabel="Step 3 · Mappings"
        next={{ id: 'quality', label: '4. Data Quality Rules' }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
