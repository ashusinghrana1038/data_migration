import { useEffect, useMemo, useRef, useState } from 'react';
import { MdDelete } from 'react-icons/md';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

const COLLAPSE_DURATION_MS = 280;

export function MigrationsPage({
  migrations,
  onSelectMigration,
  onNavigate,
  onStartNewMigration,
  onDeleteMigration,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [pathwayFilter, setPathwayFilter] = useState('All pathways');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [exitingRows, setExitingRows] = useState({});
  const [collapsingIds, setCollapsingIds] = useState(() => new Set());
  const timersRef = useRef([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  const counts = useMemo(() => {
    return {
      All: migrations.length,
      Running: migrations.filter((m) => m.lifecycle === 'RUNNING' || m.lifecycle === 'VALIDATING').length,
      'Needs approval': migrations.filter((m) => m.lifecycle === 'PLANNING').length,
      Failed: migrations.filter((m) => m.lifecycle === 'FAILED' || m.lifecycle === 'CANCELLED').length,
      Completed: migrations.filter((m) => m.lifecycle === 'COMPLETED').length,
    };
  }, [migrations]);

  const pathways = useMemo(() => {
    const unique = Array.from(new Set(migrations.map((m) => m.pathway)));
    return ['All pathways', ...unique];
  }, [migrations]);

  const mergedMigrations = useMemo(() => {
    const liveIds = new Set(migrations.map((m) => m.id));
    const list = [...migrations];
    Object.values(exitingRows).forEach(({ row, index }) => {
      if (!liveIds.has(row.id)) {
        const insertAt = Math.min(index, list.length);
        list.splice(insertAt, 0, row);
      }
    });
    return list;
  }, [migrations, exitingRows]);

  const filtered = useMemo(() => {
    return mergedMigrations.filter((m) => {
      if (statusFilter === 'Running' && m.lifecycle !== 'RUNNING' && m.lifecycle !== 'VALIDATING') return false;
      if (statusFilter === 'Needs approval' && m.lifecycle !== 'PLANNING') return false;
      if (statusFilter === 'Failed' && m.lifecycle !== 'FAILED' && m.lifecycle !== 'CANCELLED') return false;
      if (statusFilter === 'Completed' && m.lifecycle !== 'COMPLETED') return false;
      if (pathwayFilter !== 'All pathways' && m.pathway !== pathwayFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          m.id.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.pathway.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [mergedMigrations, statusFilter, pathwayFilter, search]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    const rowIndex = Math.max(0, migrations.findIndex((m) => m.id === target.id));

    setIsDeleting(true);
    setExitingRows((prev) => ({
      ...prev,
      [target.id]: { row: target, index: rowIndex },
    }));

    const ok = await onDeleteMigration(target.id);
    setIsDeleting(false);

    if (ok === false) {
      setExitingRows((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      return;
    }

    setDeleteTarget(null);
    setCollapsingIds((prev) => {
      const next = new Set(prev);
      next.add(target.id);
      return next;
    });

    const timer = setTimeout(() => {
      setExitingRows((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      setCollapsingIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }, COLLAPSE_DURATION_MS);
    timersRef.current.push(timer);
  };

  const handleExportCsv = () => {
    const header = 'ID,Name,Pathway,Type,Status,Step,Cloud,Updated\n';
    const rows = filtered
      .map(
        (m) =>
          `"${m.id}","${m.name}","${m.pathway}","${m.type}","${m.status}",${m.current_step},"${m.cloud_target}","${m.updated}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'waypoint-migrations.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Migrations</h1>
          <p className="wp-page-subtitle">
            Every migration, whatever the pathway. Status follows the lifecycle: Created, Discovering, Planning, Approved, Running, Validating, then Completed or Failed.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={handleExportCsv}>
            Export CSV
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={onStartNewMigration}>
            New migration
          </button>
        </div>
      </div>

      <section className="wp-card wp-card--flush">
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--color-border-light)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div className="wp-filter-pills">
            {Object.entries(counts).map(([label, count]) => (
              <button
                key={label}
                type="button"
                className={`wp-filter-pill ${statusFilter === label ? 'is-active' : ''}`}
                onClick={() => setStatusFilter(label)}
              >
                <span>{label}</span>
                <span style={{ opacity: 0.75 }}>{count}</span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <select
              aria-label="Filter by pathway"
              className="wp-select"
              style={{ width: 190 }}
              value={pathwayFilter}
              onChange={(e) => setPathwayFilter(e.target.value)}
            >
              {pathways.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="search"
              className="wp-input"
              style={{ width: 210 }}
              placeholder="Filter by name or ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Filter migrations by name or ID"
            />
          </div>
        </div>

        <div className="wp-table-wrap">
          <table className="wp-table">
            <thead>
              <tr>
                <th>Migration</th>
                <th>Pathway</th>
                <th>Type</th>
                <th>Status</th>
                <th style={{ minWidth: 150 }}>Progress</th>
                <th>Cloud</th>
                <th>Updated</th>
                <th style={{ width: 56, textAlign: 'right' }} />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                    No migrations match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const isCollapsing = collapsingIds.has(m.id);
                  const progressVariant =
                    m.lifecycle === 'CANCELLED'
                      ? 'wp-progress-fill--orange'
                      : m.lifecycle === 'FAILED'
                        ? 'wp-progress-fill--error'
                        : m.progress === 100
                          ? 'wp-progress-fill--success'
                          : '';
                  return (
                    <tr
                      key={m.id}
                      className={`is-clickable ${isCollapsing ? 'wp-row--collapsing' : ''}`}
                      onClick={() => {
                        if (isCollapsing) return;
                        onSelectMigration(m.id);
                        onNavigate('overview');
                      }}
                    >
                      <td>
                        <div className="wp-row-collapse-cell">
                          <button
                            type="button"
                            className="wp-link-btn wp-mono"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectMigration(m.id);
                              onNavigate('overview');
                            }}
                          >
                            {m.shortId}
                          </button>
                          <div style={{ fontSize: '0.78rem', fontWeight: 500 }}>{m.name}</div>
                        </div>
                      </td>
                      <td>
                        <div className="wp-row-collapse-cell">{m.pathway}</div>
                      </td>
                      <td>
                        <div className="wp-row-collapse-cell">{m.type}</div>
                      </td>
                      <td>
                        <div className="wp-row-collapse-cell">
                          <StatusPill variant={getMigrationStatusVariant(m.status)} dot>
                            {m.status}
                          </StatusPill>
                        </div>
                      </td>
                      <td>
                        <div className="wp-row-collapse-cell">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div className="wp-progress" style={{ flex: 1 }}>
                              <div className={`wp-progress-fill ${progressVariant}`} style={{ width: `${m.progress}%` }} />
                            </div>
                            <span style={{ fontSize: '0.78rem', width: 34 }}>{m.progress}%</span>
                          </div>
                        </div>
                      </td>
                      <td style={{ textTransform: 'uppercase', fontSize: '0.75rem', fontWeight: 600 }}>
                        <div className="wp-row-collapse-cell">{m.cloud_target}</div>
                      </td>
                      <td style={{ color: 'var(--color-text-muted)' }}>
                        <div className="wp-row-collapse-cell">{m.updated}</div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div className="wp-row-collapse-cell" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="wp-btn wp-btn--danger wp-btn--sm"
                            style={{ padding: '0 8px' }}
                            title="Delete migration"
                            aria-label={`Delete ${m.name}`}
                            disabled={m.lifecycle === 'RUNNING' || m.lifecycle === 'VALIDATING' || isCollapsing}
                            onClick={() => setDeleteTarget(m)}
                          >
                            <MdDelete size={16} aria-hidden="true" />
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

        <div
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--color-border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.8rem',
            color: 'var(--color-text-muted)',
          }}
        >
          <span>
            Showing {filtered.length} of {migrations.length} migrations
          </span>
        </div>
      </section>

      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-migration-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={() => {
            if (!isDeleting) setDeleteTarget(null);
          }}
        >
          <div
            className="wp-card"
            style={{
              width: 'min(440px, 95vw)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              padding: 22,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h2 id="delete-migration-title" className="wp-card-title" style={{ margin: 0 }}>
                  Delete migration?
                </h2>
                <p className="wp-card-subtitle" style={{ marginTop: 6 }}>
                  Are you sure you want to delete <strong>{deleteTarget.name}</strong> (
                  <span className="wp-mono">{deleteTarget.shortId}</span>)? This action cannot be undone.
                </p>
              </div>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                ✕
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className="wp-btn wp-btn--secondary"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wp-btn wp-btn--danger"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
              >
                <MdDelete size={16} aria-hidden="true" />
                <span>{isDeleting ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
