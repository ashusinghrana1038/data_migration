import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepEyebrow, StepGuideBanner } from '../../shared/components/StepJourneyChrome';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function QuarantinePage({ migration, onNavigate, onRefresh }) {
  const [records, setRecords] = useState([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;

  const loadQuarantine = useCallback(async () => {
    if (!migrationId) return;
    try {
      const res = await migrationApi.listQuarantineRecords(migrationId, { skipLoader: true });
      setRecords(Array.isArray(res) ? res : []);
    } catch {
      setRecords([]);
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadQuarantine();
    }, 0);
    return () => clearTimeout(id);
  }, [loadQuarantine]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      const matchesStatus =
        statusFilter === 'All' || (rec.status || '').toUpperCase() === statusFilter;
      const matchesSearch =
        !q ||
        (rec.table_fqn || '').toLowerCase().includes(q) ||
        (rec.quarantine_uri || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [records, statusFilter, search]);

  const totals = useMemo(() => {
    return records.reduce(
      (acc, r) => {
        acc.rowsRead += Number(r.rows_read) || 0;
        acc.goodRows += Number(r.good_rows) || 0;
        acc.badRows += Number(r.bad_rows) || 0;
        if ((r.status || '').toUpperCase() === 'HELD') acc.heldCount += 1;
        return acc;
      },
      { rowsRead: 0, goodRows: 0, badRows: 0, heldCount: 0 },
    );
  }, [records]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const handleDecision = async (record, nextStatus) => {
    setUpdatingId(record.id);
    try {
      const updated = await migrationApi.promoteQuarantineRecord(
        migration.id,
        record.id,
        nextStatus,
      );
      setRecords((prev) =>
        prev.map((r) =>
          r.id === record.id ? { ...r, ...(updated || {}), status: updated?.status || nextStatus } : r,
        ),
      );
      enqueueSnackbar(
        updated?.loaded_to_target
          ? `Promoted and loaded quarantined rows for ${record.table_fqn} into Databricks target.`
          : `Quarantine batch for ${record.table_fqn} marked as ${nextStatus}.`,
        { variant: nextStatus === 'PROMOTED' ? 'success' : 'info' },
      );
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, `Failed to update quarantine batch.`), {
        variant: 'error',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleBulkDecision = async (nextStatus) => {
    if (totals.heldCount === 0 || isBulkUpdating || updatingId !== null) return;
    setIsBulkUpdating(true);
    try {
      const res = await migrationApi.bulkDecideQuarantineRecords(migration.id, nextStatus);
      const updatedMap = new Map((res?.records || []).map((item) => [item.id, item]));
      if (updatedMap.size > 0) {
        setRecords((prev) =>
          prev.map((r) => {
            const match = updatedMap.get(r.id);
            return match ? { ...r, ...match } : r;
          }),
        );
      }

      const updatedCount = res?.updated_count ?? updatedMap.size;
      const failedCount = res?.failed_count ?? 0;
      const loadedCount = res?.loaded_count ?? 0;

      if (failedCount > 0) {
        const firstErr = res?.errors?.[0]?.error;
        enqueueSnackbar(
          `Updated ${updatedCount} batch(es), ${failedCount} failed${firstErr ? `: ${firstErr}` : '.'}`,
          { variant: 'warning' },
        );
      } else if (updatedCount === 0) {
        enqueueSnackbar('No held quarantine batches to update.', { variant: 'info' });
      } else if (nextStatus === 'PROMOTED') {
        enqueueSnackbar(
          loadedCount > 0
            ? `Promoted all (${updatedCount}) batches and loaded ${loadedCount} into target.`
            : `Promoted all (${updatedCount}) quarantine batches.`,
          { variant: 'success' },
        );
      } else {
        enqueueSnackbar(`Discarded all (${updatedCount}) held quarantine batches.`, {
          variant: 'info',
        });
      }

      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to update quarantine batches.'), {
        variant: 'error',
      });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <StepEyebrow stepNum={7} stepName="QUARANTINE" migration={migration} />
          <h1 className="wp-page-title">Quarantine</h1>
          <p className="wp-page-subtitle">
            Inspect rows isolated by Data Quality Rules during execution and promote or discard held batches.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={loadQuarantine}>
            Refresh
          </button>
          <button type="button" className="wp-btn wp-btn--secondary" onClick={() => onNavigate('quality')}>
            Data Quality Rules
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('validate')}>
            Continue to Validate
          </button>
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 7 · Quarantine"
        prerequisites="PySpark execution completed or running with Data Quality Rules enabled."
        nextAction="Review held batches (rows_read, good_rows, bad_rows) and click Promote to accept or Discard to drop quarantined records."
      />

      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Held batches</div>
          <div
            className="wp-kpi-value"
            style={{ color: totals.heldCount > 0 ? 'var(--color-warning)' : 'inherit' }}
          >
            {totals.heldCount}
          </div>
          <div className="wp-kpi-sub">of {records.length} total quarantine batches</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Rows read</div>
          <div className="wp-kpi-value">{totals.rowsRead.toLocaleString()}</div>
          <div className="wp-kpi-sub">Total rows evaluated by DQ checks</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Good rows</div>
          <div className="wp-kpi-value" style={{ color: 'var(--color-success)' }}>
            {totals.goodRows.toLocaleString()}
          </div>
          <div className="wp-kpi-sub">Passed quality rules</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Bad rows</div>
          <div
            className="wp-kpi-value"
            style={{ color: totals.badRows > 0 ? 'var(--color-error)' : 'inherit' }}
          >
            {totals.badRows.toLocaleString()}
          </div>
          <div className="wp-kpi-sub">Routed to quarantine storage</div>
        </div>
      </div>

      <section className="wp-card wp-card--flush">
        <div
          className="wp-card-header"
          style={{ padding: '14px 20px', marginBottom: 0, flexWrap: 'wrap', gap: 12 }}
        >
          <div className="wp-filter-pills">
            {['All', 'HELD', 'PROMOTED', 'DISCARDED'].map((st) => (
              <button
                key={st}
                type="button"
                className={`wp-filter-pill ${statusFilter === st ? 'is-active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="wp-input"
              style={{ width: 220, height: 32, fontSize: '0.8rem' }}
              placeholder="Filter by table or URI..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="wp-btn wp-btn--primary wp-btn--sm"
              disabled={totals.heldCount === 0 || isBulkUpdating || updatingId !== null}
              onClick={() => handleBulkDecision('PROMOTED')}
            >
              Promote all{totals.heldCount > 0 ? ` (${totals.heldCount})` : ''}
            </button>
            <button
              type="button"
              className="wp-btn wp-btn--danger wp-btn--sm"
              disabled={totals.heldCount === 0 || isBulkUpdating || updatingId !== null}
              onClick={() => handleBulkDecision('DISCARDED')}
            >
              Discard all{totals.heldCount > 0 ? ` (${totals.heldCount})` : ''}
            </button>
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
                <th>Quarantine URI</th>
                <th>Status</th>
                <th>Created</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 26, color: 'var(--color-text-muted)' }}>
                    {records.length === 0
                      ? 'No quarantine batches recorded for this migration.'
                      : 'No quarantine batches match the selected filter.'}
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => {
                  const statusUpper = (rec.status || '').toUpperCase();
                  const isHeld = statusUpper === 'HELD';
                  const isBusy = updatingId === rec.id || isBulkUpdating;

                  return (
                    <tr key={rec.id}>
                      <td className="wp-mono" style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {rec.table_fqn}
                      </td>
                      <td>{(Number(rec.rows_read) || 0).toLocaleString()}</td>
                      <td style={{ color: 'var(--color-success)', fontWeight: 600 }}>
                        {(Number(rec.good_rows) || 0).toLocaleString()}
                      </td>
                      <td
                        style={{
                          color: (Number(rec.bad_rows) || 0) > 0 ? 'var(--color-error)' : 'inherit',
                          fontWeight: 600,
                        }}
                      >
                        {(Number(rec.bad_rows) || 0).toLocaleString()}
                      </td>
                      <td
                        className="wp-mono"
                        style={{
                          fontSize: '0.73rem',
                          maxWidth: 240,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: 'var(--color-text-secondary)',
                        }}
                        title={rec.quarantine_uri || ''}
                      >
                        {rec.quarantine_uri || '—'}
                      </td>
                      <td>
                        <StatusPill variant={getMigrationStatusVariant(rec.status)} dot>
                          {rec.status}
                        </StatusPill>
                      </td>
                      <td style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
                        {rec.created_at ? new Date(rec.created_at).toLocaleString() : '—'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="wp-btn wp-btn--primary wp-btn--sm"
                            disabled={!isHeld || isBusy}
                            onClick={() => handleDecision(rec, 'PROMOTED')}
                          >
                            Promote &amp; Load
                          </button>

                          <button
                            type="button"
                            className="wp-btn wp-btn--danger wp-btn--sm"
                            disabled={!isHeld || isBusy}
                            onClick={() => handleDecision(rec, 'DISCARDED')}
                          >
                            Discard
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <JourneyFooter
        prev={{ id: 'execute', label: '6. Execute' }}
        currentLabel="Step 7 · Quarantine"
        next={{ id: 'validate', label: '8. Validate' }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
