import { useEffect, useMemo, useRef, useState } from 'react';
import { MdDelete } from 'react-icons/md';
import { migrationApi } from '../../services/migrationApi';
import { BouncingLoader } from '../../shared/components/BouncingLoader';
import { StatusPill } from '../../shared/components/StatusPill';
import { formatSystemName, mapBackendMigrationToUi } from '../../utils/migrationMapper';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

const COLLAPSE_DURATION_MS = 280;
const PAGE_SIZE_OPTIONS = [10, 20, 50];

function buildPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

function formatPathwayOption(raw) {
  const [src, dst] = String(raw || '').split('->');
  if (!src || !dst) return raw;
  return `${formatSystemName(src)} → ${formatSystemName(dst)}`;
}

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
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reloadTick, setReloadTick] = useState(0);
  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [pageState, setPageState] = useState({
    items: [],
    total: 0,
    page: 1,
    page_size: 10,
    total_pages: 1,
    counts: { All: 0, Running: 0, 'Needs approval': 0, Failed: 0, Completed: 0 },
    pathways: [],
  });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [exitingRows, setExitingRows] = useState({});
  const [collapsingIds, setCollapsingIds] = useState(() => new Set());
  const timersRef = useRef([]);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setIsLoadingPage(true);
      try {
        const res = await migrationApi.listMigrationsPage(
          {
            page,
            pageSize,
            status: statusFilter,
            pathway: pathwayFilter,
            search: debouncedSearch,
          },
          { skipLoader: true },
        );
        if (cancelled || !res) return;
        const mappedItems = Array.isArray(res.items)
          ? res.items.map(mapBackendMigrationToUi)
          : [];
        setPageState({
          items: mappedItems,
          total: Number(res.total ?? mappedItems.length),
          page: Number(res.page ?? page),
          page_size: Number(res.page_size ?? pageSize),
          total_pages: Number(res.total_pages ?? 1),
          counts: res.counts || { All: 0, Running: 0, 'Needs approval': 0, Failed: 0, Completed: 0 },
          pathways: Array.isArray(res.pathways) ? res.pathways : [],
        });
        if (res.page && res.page !== page) {
          setPage(res.page);
        }
      } catch {
        if (!cancelled) {
          setPageState((prev) => ({ ...prev, items: [] }));
        }
      } finally {
        if (!cancelled) setIsLoadingPage(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [page, pageSize, statusFilter, pathwayFilter, debouncedSearch, reloadTick, migrations.length]);

  const counts = useMemo(
    () => ({
      All: pageState.counts?.All ?? 0,
      Running: pageState.counts?.Running ?? 0,
      'Needs approval': pageState.counts?.['Needs approval'] ?? 0,
      Failed: pageState.counts?.Failed ?? 0,
      Completed: pageState.counts?.Completed ?? 0,
    }),
    [pageState.counts],
  );

  const pathwayOptions = useMemo(() => {
    return (pageState.pathways || []).map((raw) => ({
      value: raw,
      label: formatPathwayOption(raw),
    }));
  }, [pageState.pathways]);

  const visibleItems = useMemo(() => {
    const liveIds = new Set(pageState.items.map((m) => m.id));
    const list = [...pageState.items];
    Object.values(exitingRows).forEach(({ row, index }) => {
      if (!liveIds.has(row.id)) {
        const insertAt = Math.min(index, list.length);
        list.splice(insertAt, 0, row);
      }
    });
    return list;
  }, [pageState.items, exitingRows]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    const rowIndex = Math.max(0, visibleItems.findIndex((m) => m.id === target.id));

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
      setReloadTick((t) => t + 1);
    }, COLLAPSE_DURATION_MS);
    timersRef.current.push(timer);
  };

  const handleExportCsv = () => {
    const header = 'ID,Name,Pathway,Type,Status,Step,Cloud,Updated\n';
    const rows = visibleItems
      .map(
        (m) =>
          `"${m.id}","${m.name}","${m.pathway}","${m.type}","${m.status}",${m.current_step},"${m.cloud_target}","${m.updated}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `waypoint-migrations-page-${pageState.page}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const startRow = pageState.total === 0 ? 0 : (pageState.page - 1) * pageState.page_size + 1;
  const endRow = Math.min(pageState.total, pageState.page * pageState.page_size);
  const pageNumbers = buildPageNumbers(pageState.page, pageState.total_pages);

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Migrations</h1>
          <p className="wp-page-subtitle">
            Every migration, newest updated/created first. Status follows the lifecycle: Created, Discovering, Planning, Approved, Running, Validating, then Completed or Failed.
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
                onClick={() => {
                  setStatusFilter(label);
                  setPage(1);
                }}
              >
                <span>{label}</span>
                <span style={{ opacity: 0.75 }}>{count}</span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isLoadingPage && <BouncingLoader size="sm" label="Loading migrations" />}
            <select
              aria-label="Filter by pathway"
              className="wp-select"
              style={{ width: 190 }}
              value={pathwayFilter}
              onChange={(e) => {
                setPathwayFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="All pathways">All pathways</option>
              {pathwayOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="search"
              className="wp-input"
              style={{ width: 210 }}
              placeholder="Filter by name or ID"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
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
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                    {isLoadingPage ? 'Loading migrations...' : 'No migrations match the current filter.'}
                  </td>
                </tr>
              ) : (
                visibleItems.map((m) => {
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
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            fontSize: '0.8rem',
            color: 'var(--color-text-muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>
              Showing {startRow}–{endRow} of {pageState.total} migrations
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span>Rows</span>
              <select
                aria-label="Rows per page"
                className="wp-select"
                style={{ width: 68, height: 28, padding: '2px 6px', fontSize: '0.78rem' }}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                {PAGE_SIZE_OPTIONS.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="wp-btn wp-btn--secondary wp-btn--sm"
              disabled={pageState.page <= 1 || isLoadingPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            {pageNumbers.map((item) =>
              typeof item === 'string' ? (
                <span key={item} style={{ padding: '0 4px' }}>
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  className={`wp-btn wp-btn--sm ${
                    item === pageState.page ? 'wp-btn--primary' : 'wp-btn--secondary'
                  }`}
                  style={{ minWidth: 32, padding: '0 8px' }}
                  disabled={isLoadingPage}
                  onClick={() => setPage(item)}
                >
                  {item}
                </button>
              ),
            )}
            <button
              type="button"
              className="wp-btn wp-btn--secondary wp-btn--sm"
              disabled={pageState.page >= pageState.total_pages || isLoadingPage}
              onClick={() => setPage((p) => Math.min(pageState.total_pages, p + 1))}
            >
              Next
            </button>
          </div>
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
