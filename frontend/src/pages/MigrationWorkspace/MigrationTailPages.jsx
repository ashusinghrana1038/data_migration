import { useCallback, useEffect, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { StepEyebrow } from '../../shared/components/StepJourneyChrome';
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
          <StepEyebrow stepNum={8} stepName="DATA VALIDATION" migration={migration} />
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
