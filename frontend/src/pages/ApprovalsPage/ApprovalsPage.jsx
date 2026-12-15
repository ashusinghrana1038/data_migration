import { useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function ApprovalsPage({
  migrations,
  session,
  onRefresh,
  onSelectMigration,
  onNavigate,
}) {
  const [filter, setFilter] = useState('Pending');
  const [selectedId, setSelectedId] = useState(null);
  const [planDetail, setPlanDetail] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const { enqueueSnackbar } = useUI();

  const pendingItems = useMemo(
    () => migrations.filter((m) => m.lifecycle === 'PLANNING'),
    [migrations],
  );
  const approvedItems = useMemo(
    () => migrations.filter((m) => ['APPROVED', 'RUNNING', 'VALIDATING', 'COMPLETED'].includes(m.lifecycle)),
    [migrations],
  );
  const rejectedItems = useMemo(
    () => migrations.filter((m) => ['FAILED', 'CANCELLED'].includes(m.lifecycle)),
    [migrations],
  );

  const visibleList =
    filter === 'Pending'
      ? pendingItems
      : filter === 'Approved'
        ? approvedItems
        : rejectedItems;

  const selected =
    visibleList.find((m) => m.id === selectedId) || visibleList[0] || null;

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    (async () => {
      try {
        const plan = await migrationApi.getLatestPlan(selected.id, { skipLoader: true });
        if (!cancelled) setPlanDetail(plan);
      } catch {
        if (!cancelled) setPlanDetail(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const activePlanDetail = selected && planDetail?.migration_id === selected.id ? planDetail : null;

  const handleApprove = async (autoExecute = true) => {
    if (!selected) return;
    try {
      const approver = session?.displayName || session?.username || 'admin';
      const res = await migrationApi.approvePlan(selected.id, {
        approved_by: approver,
        auto_execute: autoExecute,
      });
      enqueueSnackbar(
        `Plan v${res.version} approved (${res.status}).`,
        { variant: 'success' },
      );
      setDecisionNote('');
      if (onRefresh) await onRefresh();
      onSelectMigration(selected.id);
      if (autoExecute) {
        onNavigate('execute');
      }
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to approve plan.'), { variant: 'error' });
    }
  };

  const handleCancel = async () => {
    if (!selected) return;
    try {
      await migrationApi.cancelMigration(selected.id);
      enqueueSnackbar(`${selected.name} cancelled.`, { variant: 'warning' });
      if (onRefresh) await onRefresh();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Unable to cancel migration.'), { variant: 'error' });
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Approvals</h1>
          <p className="wp-page-subtitle">
            People decide, and only then does anything run. Migration plans in PLANNING wait here for human approval before execution starts.
          </p>
        </div>
        <div className="wp-filter-pills">
          <button
            type="button"
            className={`wp-filter-pill ${filter === 'Pending' ? 'is-active' : ''}`}
            onClick={() => setFilter('Pending')}
          >
            Pending {pendingItems.length}
          </button>
          <button
            type="button"
            className={`wp-filter-pill ${filter === 'Approved' ? 'is-active' : ''}`}
            onClick={() => setFilter('Approved')}
          >
            Approved {approvedItems.length}
          </button>
          <button
            type="button"
            className={`wp-filter-pill ${filter === 'Rejected' ? 'is-active' : ''}`}
            onClick={() => setFilter('Rejected')}
          >
            Cancelled / Failed {rejectedItems.length}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '360px minmax(0, 1fr)', gap: 18, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visibleList.length === 0 ? (
            <section className="wp-card">
              <p style={{ fontSize: '0.8375rem', color: 'var(--color-text-muted)' }}>
                No migrations in this queue.
              </p>
            </section>
          ) : (
            visibleList.map((item) => {
              const isSelected = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className="wp-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    border: isSelected ? '1.5px solid var(--color-brand-primary)' : '1px solid var(--color-border-light)',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <StatusPill variant={getMigrationStatusVariant(item.status)} dot>
                      {item.status}
                    </StatusPill>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{item.updated}</span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--color-text-primary)' }}>
                    {item.name}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
                    {item.pathway} · {item.cloud_target.toUpperCase()}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {selected && (
            <section className="wp-card">
              <div className="wp-card-header">
                <div>
                  <h2 className="wp-card-title">
                    {activePlanDetail ? `Plan v${activePlanDetail.version} · ` : ''}
                    {selected.name}
                  </h2>
                  <p className="wp-card-subtitle">
                    {selected.pathway} · {selected.shortId}
                  </p>
                </div>
                <StatusPill variant={getMigrationStatusVariant(selected.status)} dot>
                  {selected.status}
                </StatusPill>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', rowGap: 10, columnGap: 12, fontSize: '0.825rem', marginBottom: 16 }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Scope database</span>
                <span>{selected.sourceDb}</span>
                <span style={{ color: 'var(--color-text-muted)' }}>Schemas</span>
                <span>{(selected.scope?.schemas || []).join(', ') || 'All'}</span>
                <span style={{ color: 'var(--color-text-muted)' }}>Destination</span>
                <span>{selected.destination} ({selected.destDb})</span>
                <span style={{ color: 'var(--color-text-muted)' }}>Cloud target</span>
                <span style={{ textTransform: 'uppercase' }}>{selected.cloud_target}</span>
                <span style={{ color: 'var(--color-text-muted)' }}>Execution steps</span>
                <span>{activePlanDetail?.execution_steps?.length ?? '—'} deterministic steps</span>
              </div>

              <div className="wp-banner wp-banner--warning" style={{ fontSize: '0.8rem', marginBottom: 14 }}>
                Writes to the production destination. After approval the plan is immutable and execution runs deterministically from it.
              </div>

              {selected.lifecycle === 'PLANNING' && (
                <>
                  <div style={{ marginBottom: 14 }}>
                    <label className="input-field__label" htmlFor="approval-note">Decision note</label>
                    <textarea
                      id="approval-note"
                      className="wp-textarea"
                      rows={3}
                      placeholder="Optional note"
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="wp-btn wp-btn--primary" onClick={() => handleApprove(true)}>
                        Approve & execute
                      </button>
                      <button type="button" className="wp-btn wp-btn--secondary" onClick={() => handleApprove(false)}>
                        Approve only
                      </button>
                      <button type="button" className="wp-btn wp-btn--danger" onClick={handleCancel}>
                        Cancel migration
                      </button>
                    </div>
                    <button
                      type="button"
                      className="wp-btn wp-btn--secondary"
                      onClick={() => {
                        onSelectMigration(selected.id);
                        onNavigate('plan');
                      }}
                    >
                      Open full plan
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
