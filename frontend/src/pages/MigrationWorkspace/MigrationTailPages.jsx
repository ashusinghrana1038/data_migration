import { useCallback, useEffect, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function MetadataMigrationPage({ migration, onNavigate }) {
  const [codeObjects, setCodeObjects] = useState([]);

  useEffect(() => {
    if (!migration?.id) return;
    let cancelled = false;
    migrationApi
      .getCompatibility(migration.id, { skipLoader: true })
      .then((res) => {
        if (!cancelled) {
          const list = Array.isArray(res) ? res : [];
          setCodeObjects(list.filter((c) => !['schema', 'table'].includes(c.object_type)));
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [migration?.id]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card"><h2 className="wp-card-title">No migration selected</h2></section>
      </div>
    );
  }

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>DEFERRED METADATA · {migration.shortId}</span>
            <StatusPill variant="neutral">DETERMINISTIC ONLY</StatusPill>
          </div>
          <h1 className="wp-page-title">Deferred metadata (views, procedures, functions & constraints)</h1>
          <p className="wp-page-subtitle">
            Approved constraints, views, procedures, sequences, and grants applied after bulk data loading.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={() => onNavigate('execute')}>
            Back to Execution
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('validate')}>
            Continue to Validate
          </button>
        </div>
      </div>

      <section className="wp-card wp-card--flush">
        <div className="wp-table-wrap">
          <table className="wp-table">
            <thead>
              <tr>
                <th>Object</th>
                <th>Type</th>
                <th>Target</th>
                <th>Approved</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {codeObjects.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                    No views, procedures, functions, or other deferred objects in this migration.
                  </td>
                </tr>
              ) : (
                codeObjects.map((o) => (
                  <tr key={o.id}>
                    <td className="wp-mono" style={{ fontWeight: 600 }}>{o.source_fqn}</td>
                    <td>{o.object_type}</td>
                    <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{o.target_fqn}</td>
                    <td>{!['MANUAL', 'UNSUPPORTED'].includes((o.compatibility_status || '').toUpperCase()) ? 'Yes' : 'Unsupported'}</td>
                    <td>
                      <StatusPill variant={getMigrationStatusVariant(o.compatibility_status)} dot>{o.compatibility_status}</StatusPill>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function ValidationPage({ migration, onNavigate, onRefresh }) {
  const [results, setResults] = useState([]);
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

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 8 OF 9 · DATA VALIDATION</span>
          </div>
          <h1 className="wp-page-title">Validation</h1>
          <p className="wp-page-subtitle">
            Deterministic source-vs-target checks.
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

      <section className="wp-card wp-card--flush">
        <div className="wp-table-wrap">
          <table className="wp-table">
            <thead>
              <tr>
                <th>Table</th>
                <th>Check type</th>
                <th>Source value</th>
                <th>Target value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {results.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                    No validation results yet. Click <strong>Run validation</strong> or complete execution.
                  </td>
                </tr>
              ) : (
                results.map((r) => (
                  <tr key={r.id}>
                    <td className="wp-mono" style={{ fontWeight: 600 }}>{r.table_fqn}</td>
                    <td className="wp-mono">{r.check_type}</td>
                    <td className="wp-mono" style={{ fontSize: '0.74rem', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {String(r.source_value)}
                    </td>
                    <td className="wp-mono" style={{ fontSize: '0.74rem', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {String(r.target_value)}
                    </td>
                    <td>
                      <StatusPill variant={getMigrationStatusVariant(r.status)} dot>
                        {r.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function ReportPage({ migration }) {
  const [report, setReport] = useState(null);
  const { enqueueSnackbar } = useUI();

  useEffect(() => {
    if (!migration?.id) return;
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

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card"><h2 className="wp-card-title">No migration selected</h2></section>
      </div>
    );
  }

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

  const summary = report?.summary || {};
  const validations = Array.isArray(report?.validations) ? report.validations : [];

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 9 OF 9 · MIGRATION COMPLETION AND REPORTING</span>
          </div>
          <h1 className="wp-page-title">Migration completion report</h1>
          <p className="wp-page-subtitle">
            {report ? `${report.name} · ${report.pathway} · ${report.status}` : migration.name}
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--primary" onClick={handleDownloadReport}>
            Export report JSON
          </button>
        </div>
      </div>

      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Total objects</div>
          <div className="wp-kpi-value">{summary.total_objects ?? '—'}</div>
          <div className="wp-kpi-sub">Pathway: {report?.pathway || migration.pathway}</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Rows staged</div>
          <div className="wp-kpi-value">{summary.total_rows_staged ?? '—'}</div>
          <div className="wp-kpi-sub">{summary.total_partitions ?? 0} partitions</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Validation passed</div>
          <div className="wp-kpi-value" style={{ color: 'var(--color-success)' }}>
            {summary.validation_passed ?? 0}
          </div>
          <div className="wp-kpi-sub">{summary.validation_failed ?? 0} failed</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Unsupported / Skipped / Failed</div>
          <div className="wp-kpi-value" style={{ color: (summary.manual_or_skipped || 0) + (summary.failed_partitions || 0) > 0 ? 'var(--color-error)' : 'inherit' }}>
            {(summary.manual_or_skipped ?? 0) + (summary.failed_partitions ?? 0)}
          </div>
          <div className="wp-kpi-sub">
            {summary.manual_or_skipped ?? 0} unsupported/excluded · {summary.failed_partitions ?? 0} failed partitions
          </div>
        </div>
      </div>

      {report && (
        <>
          <section className="wp-card wp-card--flush">
            <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
              <h2 className="wp-card-title">Validation evidence ({validations.length})</h2>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Check</th>
                    <th>Status</th>
                    <th>Source value</th>
                    <th>Target value</th>
                  </tr>
                </thead>
                <tbody>
                  {validations.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--color-text-muted)' }}>
                        No validation records stored in report yet.
                      </td>
                    </tr>
                  ) : (
                    validations.map((v, idx) => (
                      <tr key={`${v.table_fqn}-${v.check_type}-${idx}`}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{v.table_fqn}</td>
                        <td>{v.check_type}</td>
                        <td>
                          <StatusPill
                            variant={v.status === 'PASS' ? 'success' : v.status === 'FAIL' ? 'error' : 'warning'}
                            dot
                          >
                            {v.status}
                          </StatusPill>
                        </td>
                        <td className="wp-mono">{v.source_value ?? '—'}</td>
                        <td className="wp-mono">{v.target_value ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="wp-card wp-card--flush">
            <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
              <h2 className="wp-card-title">Unsupported / Excluded objects ({(report.manual_or_skipped_objects || []).length})</h2>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Object</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Reason / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {(report.manual_or_skipped_objects || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'center', padding: 18, color: 'var(--color-text-muted)' }}>
                        No unsupported, skipped, or excluded objects.
                      </td>
                    </tr>
                  ) : (
                    (report.manual_or_skipped_objects || []).map((o, idx) => (
                      <tr key={`${o.source_fqn}-${idx}`}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{o.source_fqn}</td>
                        <td>{o.object_type}</td>
                        <td>
                          <StatusPill variant={['MANUAL', 'UNSUPPORTED'].includes((o.status || '').toUpperCase()) ? 'error' : 'warning'} dot>
                            {['MANUAL', 'UNSUPPORTED'].includes((o.status || '').toUpperCase()) ? 'Unsupported' : o.status}
                          </StatusPill>
                        </td>
                        <td style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                          {(o.warnings || []).join(' · ') || 'Requires manual conversion'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="wp-card wp-card--flush">
            <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
              <h2 className="wp-card-title">Failed partitions ({(report.failed_partitions || []).length})</h2>
            </div>
            <div className="wp-table-wrap">
              <table className="wp-table">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Partition</th>
                    <th>Retries</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {(report.failed_partitions || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'center', padding: 18, color: 'var(--color-success)' }}>
                        No failed partitions.
                      </td>
                    </tr>
                  ) : (
                    (report.failed_partitions || []).map((p, idx) => (
                      <tr key={`${p.table_fqn}-${p.partition_index}-${idx}`}>
                        <td className="wp-mono" style={{ fontWeight: 600 }}>{p.table_fqn}</td>
                        <td>#{p.partition_index}</td>
                        <td>{p.retry_count}</td>
                        <td style={{ color: 'var(--color-error)', fontSize: '0.78rem' }}>{p.error_message}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
