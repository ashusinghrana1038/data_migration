import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  LuCheck,
  LuChevronRight,
  LuCode,
  LuCopy,
  LuSearch,
  LuShieldAlert,
} from 'react-icons/lu';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { StepEyebrow } from '../../shared/components/StepJourneyChrome';
import {
  CheckTypeIcon,
  ValidationCheckComparison,
} from '../../shared/components/ValidationCheckComparison';
import { getMigrationStatusVariant } from '../../utils/statusVariant';
import {
  formatPrettyValue,
  inspectCheckComparison,
  isPlainObject,
} from '../../utils/validationComparison';
import './ValidationPage.css';

function renderSourceCellSummary(info) {
  if (info.kind === 'nested') {
    const sampleCols = info.columns.slice(0, 2).join(', ');
    const more = info.columns.length > 2 ? ` +${info.columns.length - 2}` : '';
    const firstDiff = info.diffs[0];
    return (
      <div className="val-summary-wrap">
        <div className="val-summary-top">
          <span className="val-chip">{info.columnCount} col{info.columnCount === 1 ? '' : 's'}</span>
          {sampleCols && <span className="val-summary-preview">{sampleCols}{more}</span>}
        </div>
        {firstDiff && (
          <span className="val-summary-preview val-summary-preview--diff">
            {firstDiff.col}.{firstDiff.metric}: {String(firstDiff.srcVal)}
          </span>
        )}
      </div>
    );
  }

  if (info.kind === 'map') {
    const entries = isPlainObject(info.srcParsed) ? Object.entries(info.srcParsed) : [];
    const firstDiff = info.diffs[0];
    const preview = entries
      .slice(0, 2)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    return (
      <div className="val-summary-wrap">
        <div className="val-summary-top">
          <span className="val-chip">{info.columnCount} col{info.columnCount === 1 ? '' : 's'}</span>
          {preview && (
            <span className="val-summary-preview">
              {preview}{entries.length > 2 ? ' …' : ''}
            </span>
          )}
        </div>
        {firstDiff && (
          <span className="val-summary-preview val-summary-preview--diff">
            {firstDiff.col}: {String(firstDiff.srcVal)}
          </span>
        )}
      </div>
    );
  }

  if (info.kind === 'array') {
    const len = Array.isArray(info.srcParsed) ? info.srcParsed.length : 0;
    return <span className="val-chip">{len} item{len === 1 ? '' : 's'}</span>;
  }

  const displayText =
    info.srcText.length > 64 ? `${info.srcText.slice(0, 61)}...` : info.srcText;
  return <span className="val-scalar-text">{displayText}</span>;
}

function renderTargetCellSummary(info) {
  if (info.kind === 'nested' || info.kind === 'map') {
    const hasDiff = info.diffCount > 0;
    const firstDiff = info.diffs[0];
    return (
      <div className="val-summary-wrap">
        <div className="val-summary-top">
          <span className={`val-chip ${hasDiff ? 'val-chip--diff' : 'val-chip--match'}`}>
            {hasDiff
              ? `${info.diffCount} mismatch${info.diffCount === 1 ? '' : 'es'}`
              : `All ${info.columnCount} matched`}
          </span>
        </div>
        {firstDiff ? (
          <span className="val-summary-preview val-summary-preview--diff">
            {firstDiff.metric ? `${firstDiff.col}.${firstDiff.metric}` : firstDiff.col}:{' '}
            {String(firstDiff.srcVal)} → {String(firstDiff.tgtVal)}
            {info.diffCount > 1 ? ` (+${info.diffCount - 1} more)` : ''}
          </span>
        ) : (
          <span className="val-summary-preview">Click row to inspect full values</span>
        )}
      </div>
    );
  }

  if (info.kind === 'array') {
    const len = Array.isArray(info.tgtParsed) ? info.tgtParsed.length : 0;
    return (
      <div className="val-summary-top">
        <span className={`val-chip ${info.diffCount > 0 ? 'val-chip--diff' : 'val-chip--match'}`}>
          {len} item{len === 1 ? '' : 's'} · {info.diffCount > 0 ? 'Mismatch' : 'Matched'}
        </span>
      </div>
    );
  }

  const displayText =
    info.tgtText.length > 64 ? `${info.tgtText.slice(0, 61)}...` : info.tgtText;
  return (
    <span className={`val-scalar-text ${!info.passed ? 'val-scalar-text--diff' : ''}`}>
      {displayText}
    </span>
  );
}

function ValidationDetailPanel({ row, info }) {
  const [mismatchesOnly, setMismatchesOnly] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const { enqueueSnackbar } = useUI();

  const handleCopyJson = async (e) => {
    e.stopPropagation();
    const payload = {
      table_fqn: row.table_fqn,
      check_type: row.check_type,
      status: row.status,
      source_value: info.srcParsed ?? row.source_value,
      target_value: info.tgtParsed ?? row.target_value,
      ...(info.hasDetails ? { details: row.details } : {}),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      enqueueSnackbar('Could not copy to clipboard.', { variant: 'error' });
    }
  };

  return (
    <div className="val-expand-panel" onClick={(e) => e.stopPropagation()}>
      <div className="val-expand-panel__head">
        <div className="val-expand-panel__meta">
          <span className="val-expand-panel__fqn">{row.table_fqn}</span>
          <span>·</span>
          <span>{info.meta.label}</span>
          {info.columnCount > 0 && (
            <>
              <span>·</span>
              <span>
                {info.columnCount} column{info.columnCount === 1 ? '' : 's'}
                {info.diffCount > 0 ? ` (${info.diffCount} mismatch${info.diffCount === 1 ? '' : 'es'})` : ' (all matched)'}
              </span>
            </>
          )}
        </div>

        <div className="val-expand-panel__actions">
          {info.isStructured && info.diffCount > 0 && info.columnCount > 1 && (
            <button
              type="button"
              className={`wp-btn wp-btn--sm ${mismatchesOnly ? 'wp-btn--primary' : 'wp-btn--secondary'}`}
              onClick={() => setMismatchesOnly((v) => !v)}
            >
              <LuShieldAlert size={13} aria-hidden="true" />
              {mismatchesOnly ? 'Show all columns' : 'Mismatches only'}
            </button>
          )}
          <button
            type="button"
            className={`wp-btn wp-btn--sm ${showRaw ? 'wp-btn--primary' : 'wp-btn--secondary'}`}
            onClick={() => setShowRaw((v) => !v)}
          >
            <LuCode size={13} aria-hidden="true" />
            {showRaw ? 'Structured view' : 'Raw JSON'}
          </button>
          <button
            type="button"
            className="wp-btn wp-btn--secondary wp-btn--sm"
            onClick={handleCopyJson}
          >
            {copied ? <LuCheck size={13} aria-hidden="true" /> : <LuCopy size={13} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
      </div>

      {showRaw ? (
        <div className="val-raw-grid">
          <div className="val-raw-card">
            <div className="val-raw-card__label">Source payload</div>
            <pre className="val-raw-pre">{formatPrettyValue(row.source_value)}</pre>
          </div>
          <div className="val-raw-card">
            <div className="val-raw-card__label">Target payload</div>
            <pre className="val-raw-pre">{formatPrettyValue(row.target_value)}</pre>
          </div>
        </div>
      ) : (
        <ValidationCheckComparison
          check={row}
          defaultShowAllCols
          mismatchesOnly={mismatchesOnly}
        />
      )}

      {info.hasDetails && (
        <div className="val-details-box">
          <div className="val-details-box__label">Check details</div>
          <pre className="val-details-box__pre">
            {typeof row.details === 'object'
              ? JSON.stringify(row.details, null, 2)
              : String(row.details)}
          </pre>
        </div>
      )}
    </div>
  );
}

export function ValidationPage({ migration, onNavigate, onRefresh }) {
  const [results, setResults] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;

  const loadValidation = useCallback(async () => {
    if (!migrationId) return;
    try {
      const res = await migrationApi.getValidationResults(migrationId, { skipLoader: true });
      setResults(Array.isArray(res) ? res : []);
    } catch {
      setResults([]);
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadValidation();
    }, 0);
    return () => clearTimeout(id);
  }, [loadValidation]);

  const inspectedRows = useMemo(
    () =>
      results.map((r) => ({
        row: r,
        info: inspectCheckComparison(r),
      })),
    [results],
  );

  const stats = useMemo(() => {
    let passed = 0;
    let failed = 0;
    const tables = new Set();
    inspectedRows.forEach(({ row, info }) => {
      if (row.table_fqn) tables.add(row.table_fqn);
      if (info.passed) passed += 1;
      else failed += 1;
    });
    return {
      total: inspectedRows.length,
      passed,
      failed,
      tables: tables.size,
    };
  }, [inspectedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inspectedRows.filter(({ row, info }) => {
      if (statusFilter === 'FAILED' && info.passed) return false;
      if (statusFilter === 'PASSED' && !info.passed) return false;
      if (!q) return true;
      return (
        (row.table_fqn || '').toLowerCase().includes(q) ||
        (row.check_type || '').toLowerCase().includes(q) ||
        info.meta.label.toLowerCase().includes(q)
      );
    });
  }, [inspectedRows, statusFilter, searchQuery]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card"><h2 className="wp-card-title">No migration selected</h2></section>
      </div>
    );
  }

  const handleRunValidation = async () => {
    try {
      const res = await migrationApi.triggerValidation(migration.id);
      enqueueSnackbar(res.message || 'Validation completed.', { variant: 'success' });
      await loadValidation();
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Validation failed.'), { variant: 'error' });
    }
  };

  const toggleRow = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleIds = filteredRows.map(({ row }) => row.id);
  const allVisibleExpanded =
    visibleIds.length > 0 && visibleIds.every((id) => expandedIds.has(id));

  const toggleExpandAll = () => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleExpanded) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const expandFailedRows = () => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      filteredRows.forEach(({ row, info }) => {
        if (!info.passed) next.add(row.id);
      });
      return next;
    });
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <StepEyebrow stepNum={8} stepName="DATA VALIDATION" migration={migration} />
          <h1 className="wp-page-title">Validation</h1>
          <p className="wp-page-subtitle">
            Deterministic source-vs-target checks. Click any row to inspect full column metrics and payloads.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={handleRunValidation}>
            Run validation
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('report')}>
            Open final report
          </button>
        </div>
      </div>

      {stats.total > 0 && (
        <>
          <section className="wp-grid-4">
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Total checks</div>
              <div className="wp-kpi-value">{stats.total}</div>
              <div className="wp-kpi-sub">{stats.tables} table{stats.tables === 1 ? '' : 's'} validated</div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Passed</div>
              <div className="wp-kpi-value" style={{ color: '#059669' }}>{stats.passed}</div>
              <div className="wp-kpi-sub">
                {stats.total > 0 ? `${Math.round((stats.passed / stats.total) * 100)}% pass rate` : '—'}
              </div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Failed</div>
              <div
                className="wp-kpi-value"
                style={{ color: stats.failed > 0 ? '#dc2626' : 'var(--color-text-primary)' }}
              >
                {stats.failed}
              </div>
              <div className="wp-kpi-sub">
                {stats.failed > 0 ? 'Expand failed rows to see diffs' : 'Zero mismatches detected'}
              </div>
            </div>
            <div className="wp-kpi-card">
              <div className="wp-kpi-label">Status</div>
              <div className="wp-kpi-value" style={{ fontSize: '1.15rem', marginTop: 4 }}>
                <StatusPill variant={stats.failed > 0 ? 'error' : 'success'} dot>
                  {stats.failed > 0 ? 'Attention needed' : 'All checks passed'}
                </StatusPill>
              </div>
              <div className="wp-kpi-sub">Source vs. target parity</div>
            </div>
          </section>

          <div className="val-toolbar">
            <div className="val-toolbar__left">
              <div className="wp-filter-pills" role="group" aria-label="Filter validation checks">
                <button
                  type="button"
                  className={`wp-filter-pill ${statusFilter === 'ALL' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('ALL')}
                >
                  All ({stats.total})
                </button>
                <button
                  type="button"
                  className={`wp-filter-pill ${statusFilter === 'FAILED' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('FAILED')}
                >
                  Failed ({stats.failed})
                </button>
                <button
                  type="button"
                  className={`wp-filter-pill ${statusFilter === 'PASSED' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('PASSED')}
                >
                  Passed ({stats.passed})
                </button>
              </div>

              <div className="val-search-wrap">
                <LuSearch size={14} className="val-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="wp-input val-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by table or check..."
                  aria-label="Filter validation checks by table or check type"
                />
              </div>
            </div>

            <div className="val-toolbar__right">
              {stats.failed > 0 && (
                <button
                  type="button"
                  className="wp-btn wp-btn--secondary wp-btn--sm"
                  onClick={expandFailedRows}
                >
                  Expand failed
                </button>
              )}
              {filteredRows.length > 0 && (
                <button
                  type="button"
                  className="wp-btn wp-btn--secondary wp-btn--sm"
                  onClick={toggleExpandAll}
                >
                  {allVisibleExpanded ? 'Collapse all' : 'Expand all'}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <section className="wp-card wp-card--flush">
        <div className="wp-table-wrap">
          <table className="wp-table val-table">
            <thead>
              <tr>
                <th className="val-col-expand" aria-label="Expand row" />
                <th className="val-col-table">Table</th>
                <th className="val-col-type">Check type</th>
                <th className="val-col-val">Source value</th>
                <th className="val-col-val">Target value</th>
                <th className="val-col-status">Status</th>
              </tr>
            </thead>
            <tbody>
              {results.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                    No validation results yet. Click <strong>Run validation</strong> or complete execution.
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                    No checks match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ row, info }) => {
                  const isExpanded = expandedIds.has(row.id);
                  return (
                    <Fragment key={row.id}>
                      <tr
                        className={`val-row ${isExpanded ? 'is-expanded' : ''} ${!info.passed ? 'is-failed' : ''}`}
                        onClick={() => toggleRow(row.id)}
                      >
                        <td className="val-col-expand">
                          <button
                            type="button"
                            className="val-expand-btn"
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? `Collapse ${row.table_fqn} ${row.check_type}` : `Expand ${row.table_fqn} ${row.check_type}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRow(row.id);
                            }}
                          >
                            <span className="val-expand-chevron">
                              <LuChevronRight size={15} aria-hidden="true" />
                            </span>
                          </button>
                        </td>
                        <td className="wp-mono val-table-cell">{row.table_fqn}</td>
                        <td>
                          <div className="val-type-cell">
                            <span className="val-type-label">
                              <CheckTypeIcon checkType={row.check_type} size={14} />
                              {info.meta.label}
                            </span>
                            <span className="val-type-key">{row.check_type}</span>
                          </div>
                        </td>
                        <td className="val-summary-cell">{renderSourceCellSummary(info)}</td>
                        <td className="val-summary-cell">{renderTargetCellSummary(info)}</td>
                        <td>
                          <StatusPill variant={getMigrationStatusVariant(row.status)} dot>
                            {row.status}
                          </StatusPill>
                        </td>
                      </tr>

                      <tr
                        className={`val-expand-row ${isExpanded ? 'is-open' : ''}`}
                        aria-hidden={!isExpanded}
                      >
                        <td colSpan={6}>
                          <div className="val-expand-collapse" inert={!isExpanded}>
                            <div className="val-expand-collapse__inner">
                              <ValidationDetailPanel row={row} info={info} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
