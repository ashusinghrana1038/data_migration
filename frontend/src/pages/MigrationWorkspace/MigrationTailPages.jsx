import { useEffect, useState } from 'react';
import { migrationApi } from '../../services/migrationApi';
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
