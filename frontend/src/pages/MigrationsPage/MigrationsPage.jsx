import { useMemo, useState } from 'react';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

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
  const [selectedIds, setSelectedIds] = useState([]);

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

  const filtered = useMemo(() => {
    return migrations.filter((m) => {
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
  }, [migrations, statusFilter, pathwayFilter, search]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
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
                <th style={{ width: 38 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all visible migrations"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((m) => m.id) : [])
                    }
                  />
                </th>
                <th>Migration</th>
                <th>Pathway</th>
                <th>Type</th>
                <th>Status</th>
                <th style={{ minWidth: 150 }}>Progress</th>
                <th>Cloud</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                    No migrations match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const progressVariant =
                    m.lifecycle === 'FAILED' || m.lifecycle === 'CANCELLED'
                      ? 'wp-progress-fill--error'
                      : m.progress === 100
                        ? 'wp-progress-fill--success'
                        : '';
                  return (
                    <tr
                      key={m.id}
                      className="is-clickable"
                      onClick={() => {
                        onSelectMigration(m.id);
                        onNavigate('overview');
                      }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${m.id}`}
                          checked={selectedIds.includes(m.id)}
                          onChange={() => toggleSelect(m.id)}
                        />
                      </td>
                      <td>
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
                      </td>
                      <td>{m.pathway}</td>
                      <td>{m.type}</td>
                      <td>
                        <StatusPill variant={getMigrationStatusVariant(m.status)} dot>
                          {m.status}
                        </StatusPill>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="wp-progress" style={{ flex: 1 }}>
                            <div className={`wp-progress-fill ${progressVariant}`} style={{ width: `${m.progress}%` }} />
                          </div>
                          <span style={{ fontSize: '0.78rem', width: 34 }}>{m.progress}%</span>
                        </div>
                      </td>
                      <td style={{ textTransform: 'uppercase', fontSize: '0.75rem', fontWeight: 600 }}>
                        {m.cloud_target}
                      </td>
                      <td style={{ color: 'var(--color-text-muted)' }}>{m.updated}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="wp-btn wp-btn--danger wp-btn--sm"
                          disabled={m.lifecycle === 'RUNNING' || m.lifecycle === 'VALIDATING'}
                          onClick={() => onDeleteMigration(m.id)}
                        >
                          Delete
                        </button>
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
    </div>
  );
}
