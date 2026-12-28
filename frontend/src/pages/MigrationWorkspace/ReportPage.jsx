import { useEffect, useMemo, useState } from 'react';
import {
  LuCheck,
  LuChevronDown,
  LuChevronRight,
  LuCircleCheck,
  LuCircleX,
  LuColumns3,
  LuDownload,
  LuHash,
  LuPrinter,
  LuShieldAlert,
  LuShieldCheck,
  LuSigma,
  LuTable2,
} from 'react-icons/lu';
import { useUI } from '../../hooks/useUI';
import { migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { StepEyebrow } from '../../shared/components/StepJourneyChrome';
import './ReportPage.css';

const CHECK_META = {
  row_count: { label: 'Row Count', icon: LuHash, unit: 'rows' },
  schema: { label: 'Schema Columns', icon: LuColumns3, unit: 'columns' },
  null_count: { label: 'Null Count Audit', icon: LuShieldCheck },
  aggregate: { label: 'Aggregate Metrics', icon: LuSigma },
};

function getCheckMeta(checkType) {
  const key = (checkType || '').toLowerCase();
  return (
    CHECK_META[key] || {
      label: (checkType || 'Check').replace(/_/g, ' '),
      icon: LuCheck,
    }
  );
}

/**
 * Safely parses JSON or Python-style dict/list strings (single quotes, None, True, False).
 */
function parseStructuredValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;

  const text = String(raw).trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    // Fall through to Python literal normalization
  }

  let out = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      out += ch;
      escaped = true;
      continue;
    }

    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      out += '"';
      continue;
    }

    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      out += ch;
      continue;
    }

    if (inSingle && ch === '"') {
      out += '\\"';
      continue;
    }

    if (!inSingle && !inDouble) {
      if (text.startsWith('None', i) && !/[A-Za-z0-9_]/.test(text[i - 1] || '') && !/[A-Za-z0-9_]/.test(text[i + 4] || '')) {
        out += 'null';
        i += 3;
        continue;
      }
      if (text.startsWith('True', i) && !/[A-Za-z0-9_]/.test(text[i - 1] || '') && !/[A-Za-z0-9_]/.test(text[i + 4] || '')) {
        out += 'true';
        i += 3;
        continue;
      }
      if (text.startsWith('False', i) && !/[A-Za-z0-9_]/.test(text[i - 1] || '') && !/[A-Za-z0-9_]/.test(text[i + 5] || '')) {
        out += 'false';
        i += 4;
        continue;
      }
    }

    out += ch;
  }

  try {
    return JSON.parse(out);
  } catch {
    return text;
  }
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function formatScalar(val, unit) {
  if (val === null || val === undefined || val === '') return 'Missing / N/A';
  if (typeof val === 'number' || (/^-?\d+(\.\d+)?$/.test(String(val)) && unit)) {
    const num = Number(val);
    const formatted = Number.isFinite(num) ? num.toLocaleString() : String(val);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  return String(val);
}

function shortTableName(fqn) {
  if (!fqn) return 'Unknown table';
  const parts = String(fqn).split('.');
  return parts[parts.length - 1] || fqn;
}

function CheckComparisonBody({ check }) {
  const [showAllCols, setShowAllCols] = useState(false);
  const checkType = (check.check_type || '').toLowerCase();
  const meta = getCheckMeta(checkType);
  const srcParsed = useMemo(() => parseStructuredValue(check.source_value), [check.source_value]);
  const tgtParsed = useMemo(() => parseStructuredValue(check.target_value), [check.target_value]);
  const passed = (check.status || '').toUpperCase() === 'PASS';

  const isNestedMetrics =
    (isPlainObject(srcParsed) && Object.values(srcParsed).some((v) => isPlainObject(v))) ||
    (isPlainObject(tgtParsed) && Object.values(tgtParsed).some((v) => isPlainObject(v)));

  if (isNestedMetrics) {
    const cols = Array.from(
      new Set([
        ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
        ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
      ]),
    );

    return (
      <div className="report-agg-list">
        {cols.map((col) => {
          const sObj = isPlainObject(srcParsed?.[col]) ? srcParsed[col] : {};
          const tObj = isPlainObject(tgtParsed?.[col]) ? tgtParsed[col] : {};
          const metricKeys = Array.from(new Set([...Object.keys(sObj), ...Object.keys(tObj)]));
          const colHasDiff = metricKeys.some((k) => String(sObj[k] ?? '') !== String(tObj[k] ?? ''));

          return (
            <div key={col} className={`report-agg-col ${colHasDiff ? 'is-diff' : ''}`}>
              <div className="report-agg-col__name">
                <span>{col}</span>
                {colHasDiff ? (
                  <StatusPill variant="error">Mismatch</StatusPill>
                ) : (
                  <StatusPill variant="success">Matched</StatusPill>
                )}
              </div>
              <div className="report-agg-metrics">
                {metricKeys.map((k) => {
                  const sVal = sObj[k] ?? '—';
                  const tVal = tObj[k] ?? '—';
                  const diff = String(sVal) !== String(tVal);
                  return (
                    <div key={k} className={`report-agg-metric ${diff ? 'is-diff' : ''}`}>
                      <div className="report-agg-metric__key">{k}</div>
                      <div className="report-agg-metric__pair">
                        {diff ? `${sVal} → ${tVal}` : `${sVal}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (isPlainObject(srcParsed) || isPlainObject(tgtParsed)) {
    const cols = Array.from(
      new Set([
        ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
        ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
      ]),
    ).sort((a, b) => {
      const aDiff = String(srcParsed?.[a] ?? '') !== String(tgtParsed?.[a] ?? '') ? 0 : 1;
      const bDiff = String(srcParsed?.[b] ?? '') !== String(tgtParsed?.[b] ?? '') ? 0 : 1;
      return aDiff - bDiff || a.localeCompare(b);
    });

    const visibleCols = showAllCols ? cols : cols.slice(0, 6);

    return (
      <div>
        <div className="report-kv-grid">
          {visibleCols.map((col) => {
            const sVal = srcParsed?.[col];
            const tVal = tgtParsed?.[col];
            const diff = String(sVal ?? '') !== String(tVal ?? '');
            return (
              <div key={col} className={`report-kv-item ${diff ? 'is-diff' : ''}`}>
                <div className="report-kv-item__col">
                  <span>{col}</span>
                  {diff ? (
                    <LuCircleX size={13} color="#dc2626" aria-hidden="true" />
                  ) : (
                    <LuCircleCheck size={13} color="#059669" aria-hidden="true" />
                  )}
                </div>
                <div className="report-kv-item__vals">
                  <span>Src: {sVal ?? '—'}</span>
                  <span>Tgt: {tVal ?? '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
        {cols.length > 6 && (
          <button
            type="button"
            className="wp-btn wp-btn--ghost wp-btn--sm"
            style={{ marginTop: 8 }}
            onClick={() => setShowAllCols((v) => !v)}
          >
            {showAllCols ? 'Show fewer columns' : `Show all ${cols.length} columns`}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="report-scalar-compare">
      <div className="report-scalar-box">
        <div className="report-scalar-box__label">Source</div>
        <div className="report-scalar-box__val">{formatScalar(srcParsed, meta.unit)}</div>
      </div>
      <span className="report-compare-arrow" aria-hidden="true">
        {passed ? '=' : '≠'}
      </span>
      <div className={`report-scalar-box ${!passed ? 'report-scalar-box--mismatch' : ''}`}>
        <div className="report-scalar-box__label">Target</div>
        <div className="report-scalar-box__val">{formatScalar(tgtParsed, meta.unit)}</div>
      </div>
    </div>
  );
}

export function ReportPage({ migration }) {
  const [report, setReport] = useState(null);
  const [tableFilter, setTableFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTables, setExpandedTables] = useState(() => new Set());
  const { enqueueSnackbar } = useUI();

  useEffect(() => {
    if (!migration?.id) return undefined;
    let cancelled = false;
    migrationApi
      .getMigrationReport(migration.id, { skipLoader: true })
      .then((res) => {
        if (!cancelled) setReport(res);
      })
      .catch(() => {
        if (!cancelled) setReport(null);
      });
    return () => {
      cancelled = true;
    };
  }, [migration?.id]);

  const summary = report?.summary || {};
  const validations = useMemo(
    () => (Array.isArray(report?.validations) ? report.validations : []),
    [report],
  );

  const groupedTables = useMemo(() => {
    const byTable = new Map();
    validations.forEach((v) => {
      const key = v.table_fqn || 'Unknown table';
      if (!byTable.has(key)) {
        byTable.set(key, {
          tableFqn: key,
          checks: [],
          passedCount: 0,
          failedCount: 0,
        });
      }
      const entry = byTable.get(key);
      entry.checks.push(v);
      if ((v.status || '').toUpperCase() === 'PASS') {
        entry.passedCount += 1;
      } else {
        entry.failedCount += 1;
      }
    });

    return Array.from(byTable.values()).sort((a, b) => {
      if (a.failedCount > 0 && b.failedCount === 0) return -1;
      if (b.failedCount > 0 && a.failedCount === 0) return 1;
      return a.tableFqn.localeCompare(b.tableFqn);
    });
  }, [validations]);

  const passedTablesCount = useMemo(
    () => groupedTables.filter((t) => t.failedCount === 0).length,
    [groupedTables],
  );
  const failedTablesCount = useMemo(
    () => groupedTables.filter((t) => t.failedCount > 0).length,
    [groupedTables],
  );

  const filteredTables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groupedTables.filter((t) => {
      if (tableFilter === 'PASSED' && t.failedCount > 0) return false;
      if (tableFilter === 'FAILED' && t.failedCount === 0) return false;
      if (q && !t.tableFqn.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [groupedTables, tableFilter, searchQuery]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const totalChecks = validations.length;
  const passedChecks = summary.validation_passed ?? validations.filter((v) => v.status === 'PASS').length;
  const failedChecks = summary.validation_failed ?? totalChecks - passedChecks;
  const passRate = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : null;
  const passWidthPct = totalChecks > 0 ? (passedChecks / totalChecks) * 100 : 0;
  const failWidthPct = totalChecks > 0 ? (failedChecks / totalChecks) * 100 : 0;

  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset =
    passRate !== null
      ? ringCircumference * (1 - passRate / 100)
      : ringCircumference;

  const manualOrSkipped = report?.manual_or_skipped_objects || [];
  const failedPartitions = report?.failed_partitions || [];
  const attentionTotal = (summary.manual_or_skipped ?? manualOrSkipped.length) + (summary.failed_partitions ?? failedPartitions.length);

  const handleDownloadReport = () => {
    const blob = new Blob([JSON.stringify(report || migration, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${migration.shortId}-migration-report.json`;
    a.click();
    URL.revokeObjectURL(url);
    enqueueSnackbar('Migration report JSON exported.', { variant: 'success' });
  };

  const toggleTableExpanded = (tableFqn) => {
    setExpandedTables((prev) => {
      const next = new Set(prev);
      if (next.has(tableFqn)) next.delete(tableFqn);
      else next.add(tableFqn);
      return next;
    });
  };

  const allExpanded =
    filteredTables.length > 0 && filteredTables.every((t) => expandedTables.has(t.tableFqn));

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedTables(new Set());
    } else {
      setExpandedTables(new Set(filteredTables.map((t) => t.tableFqn)));
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <StepEyebrow
            stepNum={9}
            stepName="MIGRATION COMPLETION AND REPORTING"
            migration={migration}
          />
          <h1 className="wp-page-title">Migration completion report</h1>
          <p className="wp-page-subtitle">
            Executive summary, per-table validation audit, and operational exceptions.
          </p>
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={() => window.print()}
          >
            <LuPrinter size={15} aria-hidden="true" />
            Print / PDF
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={handleDownloadReport}>
            <LuDownload size={15} aria-hidden="true" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Executive Scorecard Banner */}
      <section className="report-hero">
        <div className="report-hero__meta">
          <div className="report-hero__badges">
            <span className="report-hero__badge report-hero__badge--teal">
              {report?.status || migration.lifecycle || 'REPORT'}
            </span>
            <span className="report-hero__badge">
              {report?.pathway || migration.pathway}
            </span>
            {failedChecks > 0 && (
              <span className="report-hero__badge report-hero__badge--error">
                {failedChecks} validation check{failedChecks > 1 ? 's' : ''} failed
              </span>
            )}
          </div>

          <h2 className="report-hero__title">{report?.name || migration.name}</h2>
          <p className="report-hero__sub">
            {report?.updated_at
              ? `Last updated ${new Date(report.updated_at).toLocaleString()}`
              : 'Real-time migration report snapshot'}
            {groupedTables.length > 0
              ? ` · ${groupedTables.length} validated table${groupedTables.length > 1 ? 's' : ''}`
              : ''}
          </p>

          {totalChecks > 0 && (
            <div className="report-hero__progress-wrap">
              <div className="report-hero__progress-bar" aria-label="Validation pass ratio">
                <div className="report-hero__progress-pass" style={{ width: `${passWidthPct}%` }} />
                <div className="report-hero__progress-fail" style={{ width: `${failWidthPct}%` }} />
              </div>
              <div className="report-hero__progress-legend">
                <span>{passedChecks} Passed</span>
                <span>{failedChecks} Failed</span>
                <span>{totalChecks} Total checks</span>
              </div>
            </div>
          )}
        </div>

        <div className="report-hero__ring-card">
          <div className="report-ring">
            <svg width="74" height="74" viewBox="0 0 74 74" aria-hidden="true">
              <circle
                cx="37"
                cy="37"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="7"
              />
              <circle
                cx="37"
                cy="37"
                r={ringRadius}
                fill="none"
                stroke={failedChecks > 0 && passRate !== 100 ? '#f87171' : '#47d7ac'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
                transform="rotate(-90 37 37)"
              />
            </svg>
            <div className="report-ring__value">
              {passRate !== null ? `${passRate}%` : '—'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#cbd5e1', fontWeight: 600 }}>
              Validation Score
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#ffffff', marginTop: 2 }}>
              {passRate === null
                ? 'Not run yet'
                : failedChecks === 0
                  ? 'All checks passed'
                  : `${failedChecks} issue${failedChecks > 1 ? 's' : ''} detected`}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'rgba(226, 232, 240, 0.78)', marginTop: 2 }}>
              {passedTablesCount} of {groupedTables.length} tables clean
            </div>
          </div>
        </div>
      </section>

      {/* Summary KPIs */}
      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Total objects</div>
          <div className="wp-kpi-value">{summary.total_objects ?? '—'}</div>
          <div className="wp-kpi-sub">Pathway: {report?.pathway || migration.pathway}</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Rows staged</div>
          <div className="wp-kpi-value">
            {summary.total_rows_staged != null ? Number(summary.total_rows_staged).toLocaleString() : '—'}
          </div>
          <div className="wp-kpi-sub">
            {summary.total_partitions ?? 0} partitions · {summary.retries_total ?? 0} retries
          </div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Validation passed</div>
          <div className="wp-kpi-value" style={{ color: 'var(--color-success)' }}>
            {passedChecks}
          </div>
          <div className="wp-kpi-sub">{failedChecks} failed across {groupedTables.length} tables</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Exceptions &amp; Skipped</div>
          <div
            className="wp-kpi-value"
            style={{ color: attentionTotal > 0 ? 'var(--color-error)' : 'var(--color-success)' }}
          >
            {attentionTotal}
          </div>
          <div className="wp-kpi-sub">
            {summary.manual_or_skipped ?? manualOrSkipped.length} unsupported/excluded · {summary.failed_partitions ?? failedPartitions.length} failed partitions
          </div>
        </div>
      </div>

      {/* Grouped Table Validation Cards */}
      {report && (
        <>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="report-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <h2 className="wp-card-title" style={{ margin: 0 }}>
                  Table validation breakdown
                </h2>
                <div className="wp-filter-pills">
                  {[
                    { id: 'ALL', label: `All tables (${groupedTables.length})` },
                    { id: 'PASSED', label: `Passed (${passedTablesCount})` },
                    { id: 'FAILED', label: `Failed (${failedTablesCount})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`wp-filter-pill ${tableFilter === f.id ? 'is-active' : ''}`}
                      onClick={() => setTableFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="report-toolbar__right">
                <input
                  type="search"
                  className="wp-input"
                  style={{ width: 230, height: 32, fontSize: '0.8rem' }}
                  placeholder="Filter by table name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {filteredTables.length > 0 && (
                  <button
                    type="button"
                    className="wp-btn wp-btn--secondary wp-btn--sm"
                    onClick={handleToggleAll}
                  >
                    {allExpanded ? 'Collapse all' : 'Expand all'}
                  </button>
                )}
              </div>
            </div>

            {filteredTables.length === 0 ? (
              <section className="wp-card" style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                {groupedTables.length === 0
                  ? 'No validation records stored in this report yet.'
                  : 'No tables match the current filter.'}
              </section>
            ) : (
              <div className="report-table-list">
                {filteredTables.map((tableGroup) => {
                  const hasFailure = tableGroup.failedCount > 0;
                  const isCollapsed = !expandedTables.has(tableGroup.tableFqn);

                  return (
                    <article
                      key={tableGroup.tableFqn}
                      className={`report-table-card ${hasFailure ? 'is-failed' : 'is-passed'}`}
                    >
                      <button
                        type="button"
                        className="report-table-card__header"
                        onClick={() => toggleTableExpanded(tableGroup.tableFqn)}
                        aria-expanded={!isCollapsed}
                      >
                        <div className="report-table-card__title-group">
                          <div className="report-table-card__name">
                            <LuTable2 size={16} aria-hidden="true" />
                            <span>{shortTableName(tableGroup.tableFqn)}</span>
                          </div>
                          <span className="report-table-card__fqn">{tableGroup.tableFqn}</span>
                        </div>

                        <div className="report-table-card__summary">
                          <div className="report-check-chips">
                            {tableGroup.checks.map((c, idx) => {
                              const pass = (c.status || '').toUpperCase() === 'PASS';
                              const meta = getCheckMeta(c.check_type);
                              return (
                                <span
                                  key={`${c.check_type}-${idx}`}
                                  className={`report-check-chip ${pass ? 'report-check-chip--pass' : 'report-check-chip--fail'}`}
                                >
                                  {pass ? <LuCheck size={11} aria-hidden="true" /> : <LuCircleX size={11} aria-hidden="true" />}
                                  {meta.label}
                                </span>
                              );
                            })}
                          </div>

                          <StatusPill variant={hasFailure ? 'error' : 'success'} dot>
                            {hasFailure
                              ? `${tableGroup.failedCount} failed`
                              : `${tableGroup.passedCount}/${tableGroup.checks.length} passed`}
                          </StatusPill>

                          {isCollapsed ? (
                            <LuChevronRight size={17} color="#64748b" aria-hidden="true" />
                          ) : (
                            <LuChevronDown size={17} color="#64748b" aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="report-table-card__body">
                          <div className="report-checks-grid">
                            {tableGroup.checks.map((check, idx) => {
                              const pass = (check.status || '').toUpperCase() === 'PASS';
                              const meta = getCheckMeta(check.check_type);
                              const CheckIcon = meta.icon;
                              const checkTypeLower = (check.check_type || '').toLowerCase();
                              const isWide = checkTypeLower === 'null_count' || checkTypeLower === 'aggregate';

                              return (
                                <div
                                  key={`${check.check_type}-${idx}`}
                                  className={`report-check-tile ${isWide ? 'report-check-tile--wide' : ''} ${!pass ? 'is-failed' : ''}`}
                                >
                                  <div className="report-check-tile__head">
                                    <span className="report-check-tile__label">
                                      <CheckIcon size={15} aria-hidden="true" />
                                      {meta.label}
                                    </span>
                                    <StatusPill variant={pass ? 'success' : 'error'} dot>
                                      {check.status}
                                    </StatusPill>
                                  </div>

                                  <CheckComparisonBody check={check} />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Operational Exceptions & Non-migrated Objects */}
          <div className="wp-grid-2">
            <section className="wp-card">
              <div className="wp-card-header">
                <div>
                  <h2 className="wp-card-title">Unsupported / Excluded objects</h2>
                  <p className="wp-card-subtitle">
                    Objects skipped or flagged for manual follow-up
                  </p>
                </div>
                <StatusPill variant={manualOrSkipped.length > 0 ? 'warning' : 'success'}>
                  {manualOrSkipped.length}
                </StatusPill>
              </div>

              {manualOrSkipped.length === 0 ? (
                <div className="report-clean-state">
                  <LuShieldCheck size={18} aria-hidden="true" />
                  <span>All discovered objects were compatible and included.</span>
                </div>
              ) : (
                <div className="report-exceptions-list">
                  {manualOrSkipped.map((o, idx) => {
                    const isUnsupported = ['MANUAL', 'UNSUPPORTED'].includes((o.status || '').toUpperCase());
                    return (
                      <div key={`${o.source_fqn}-${idx}`} className="report-exception-item">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span className="wp-mono" style={{ fontWeight: 600, fontSize: '0.8rem' }}>
                            {o.source_fqn}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <StatusPill variant="neutral">{o.object_type}</StatusPill>
                            <StatusPill variant={isUnsupported ? 'error' : 'warning'} dot>
                              {isUnsupported ? 'Unsupported' : o.status}
                            </StatusPill>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>
                          {(o.warnings || []).join(' · ') || 'Requires manual conversion'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="wp-card">
              <div className="wp-card-header">
                <div>
                  <h2 className="wp-card-title">Failed partitions</h2>
                  <p className="wp-card-subtitle">
                    Data transfer chunks that errored after retries
                  </p>
                </div>
                <StatusPill variant={failedPartitions.length > 0 ? 'error' : 'success'}>
                  {failedPartitions.length}
                </StatusPill>
              </div>

              {failedPartitions.length === 0 ? (
                <div className="report-clean-state">
                  <LuCircleCheck size={18} aria-hidden="true" />
                  <span>No failed partitions during execution.</span>
                </div>
              ) : (
                <div className="report-exceptions-list">
                  {failedPartitions.map((p, idx) => (
                    <div
                      key={`${p.table_fqn}-${p.partition_index}-${idx}`}
                      className="report-exception-item report-exception-item--error"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="wp-mono" style={{ fontWeight: 600, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <LuShieldAlert size={14} color="#dc2626" aria-hidden="true" />
                          {p.table_fqn}
                        </span>
                        <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                          Partition #{p.partition_index} · {p.retry_count} retries
                        </span>
                      </div>
                      <span style={{ fontSize: '0.76rem', color: 'var(--color-error)' }}>
                        {p.error_message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
