import { useEffect, useRef, useState } from 'react';
import { BsTextIndentLeft, BsTextIndentRight } from 'react-icons/bs';
import { AWS_CONFIG_TYPE, CLOUD_LABEL } from '../../BaseUrls';
import { useUI } from '../../hooks/useUI';
import { BouncingLoader } from '../../shared/components/BouncingLoader';
import { BrandLogo } from '../../shared/components/BrandLogo';
import { Icon } from '../../shared/components/Icons';
import { StatusPill } from '../../shared/components/StatusPill';
import { cn } from '../../utils/classNames';
import './AppShell.css';

const MIGRATION_NAV = [
  { id: 'overview', label: 'Overview', icon: 'overview', stepNum: null },
  { id: 'configure', label: 'Configure', stepNum: '1', order: 1 },
  { id: 'discover', label: 'Discover', stepNum: '2', order: 2 },
  { id: 'analyze', label: 'Mappings', stepNum: '3', order: 3 },
  { id: 'quality', label: 'Data Quality Rules', stepNum: '4', order: 4 },
  { id: 'plan', label: 'Plan & waves', stepNum: '5', order: 5 },
  { id: 'execute', label: 'Execute', stepNum: '6', order: 6 },
  { id: 'quarantine', label: 'Quarantine', stepNum: '7', order: 7 },
  { id: 'validate', label: 'Validate', stepNum: '8', order: 8 },
  { id: 'report', label: 'Report', stepNum: '9', order: 9 },
];

const MIGRATION_WORKSPACE_ROUTES = new Set([...MIGRATION_NAV.map((item) => item.id), 'metadata']);

const PLATFORM_NAV = [
  { id: 'connectors', label: 'Connectors', icon: 'connections' },
  { id: 'health', label: 'Platform health', icon: 'health' },
];

export function AppShell({
  route,
  isNewMigration = false,
  onNavigate,
  migrations,
  activeMigration,
  onSelectMigration,
  pendingApprovalsCount,
  breadcrumbs,
  session,
  backendConnected,
  onRefresh,
  onSignOut,
  children,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);
  const { isLoading, loaderMessage, registerScopedLoader } = useUI();

  useEffect(() => registerScopedLoader(), [registerScopedLoader]);

  useEffect(() => {
    if (!userMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const searchResults = trimmedQuery
    ? [
      ...migrations
        .filter(
          (m) =>
            m.id.toLowerCase().includes(trimmedQuery) ||
            m.name.toLowerCase().includes(trimmedQuery) ||
            m.pathway.toLowerCase().includes(trimmedQuery),
        )
        .map((m) => ({
          type: 'Migration',
          label: `${m.id} · ${m.name}`,
          sub: m.pathway,
          action: () => {
            onSelectMigration(m.id);
            onNavigate('overview');
            setSearchQuery('');
          },
        })),
      ...['customers', 'orders', 'order_items', 'payments', 'audit_events', 'addresses']
        .filter((t) => t.includes(trimmedQuery))
        .map((t) => ({
          type: 'Table',
          label: `dbo.${t}`,
          sub: 'Catalog explorer · MIG-001',
          action: () => {
            onSelectMigration('MIG-001');
            onNavigate('discover', { tab: 'catalog' });
            setSearchQuery('');
          },
        })),
    ].slice(0, 6)
    : [];

  const getStepState = (item) => {
    if (!activeMigration) return 'pending';
    if (item.order <= activeMigration.completedStep) return 'done';
    if (route === item.id) return 'active';
    if (activeMigration.activeStep === String(item.order)) {
      return 'active';
    }
    return 'pending';
  };

  const showMigrationSection = Boolean(activeMigration) && MIGRATION_WORKSPACE_ROUTES.has(route) && !isNewMigration;

  return (
    <div className="app-shell">
      <aside
        className={cn('app-sidebar', !sidebarOpen && 'is-collapsed')}
        aria-label="Primary navigation"
      >
        <div className="app-sidebar__brand">
          <BrandLogo />
        </div>

        <div className="app-sidebar__section">
          <div className="app-sidebar__section-label">Workspace</div>
          <nav className="app-sidebar__nav">
            <button
              type="button"
              title="Dashboard"
              aria-label="Dashboard"
              className={cn('app-sidebar__item', route === 'dashboard' && 'is-active')}
              onClick={() => onNavigate('dashboard')}
            >
              <span className="app-sidebar__item-left">
                <Icon name="dashboard" size={16} />
                <span className="app-sidebar__item-label">Dashboard</span>
              </span>
            </button>
            <button
              type="button"
              title="Migrations"
              aria-label="Migrations"
              className={cn('app-sidebar__item', route === 'migrations' && 'is-active')}
              onClick={() => onNavigate('migrations')}
            >
              <span className="app-sidebar__item-left">
                <Icon name="migrations" size={16} />
                <span className="app-sidebar__item-label">Migrations</span>
              </span>
            </button>
            <button
              type="button"
              title="Approvals"
              aria-label="Approvals"
              className={cn('app-sidebar__item', route === 'approvals' && 'is-active')}
              onClick={() => onNavigate('approvals')}
            >
              <span className="app-sidebar__item-left">
                <Icon name="approvals" size={16} />
                <span className="app-sidebar__item-label">Approvals</span>
              </span>
              {pendingApprovalsCount > 0 && (
                <span className="app-sidebar__badge">{pendingApprovalsCount}</span>
              )}
            </button>
          </nav>
        </div>

        {showMigrationSection && (
          <div className="app-sidebar__section">
            <div className="app-sidebar__section-label">Migration</div>
            <nav className="app-sidebar__nav">
              {MIGRATION_NAV.map((item) => {
                const stepState = item.stepNum ? getStepState(item) : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.stepNum ? `${item.stepNum}. ${item.label}` : item.label}
                    aria-label={item.label}
                    className={cn('app-sidebar__item', route === item.id && 'is-active')}
                    onClick={() => onNavigate(item.id)}
                  >
                    <span className="app-sidebar__item-left">
                      {item.stepNum ? (
                        <span
                          className={cn(
                            'app-step-badge',
                            item.wide && 'app-step-badge--wide',
                            `app-step-badge--${stepState}`,
                          )}
                        >
                          {item.stepNum}
                        </span>
                      ) : (
                        <Icon name={item.icon} size={16} />
                      )}
                      <span className="app-sidebar__item-label">{item.label}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        <div className="app-sidebar__section">
          <div className="app-sidebar__section-label">Platform</div>
          <nav className="app-sidebar__nav">
            {PLATFORM_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                className={cn('app-sidebar__item', route === item.id && 'is-active')}
                onClick={() => onNavigate(item.id)}
              >
                <span className="app-sidebar__item-left">
                  <Icon name={item.icon} size={16} />
                  <span className="app-sidebar__item-label">{item.label}</span>
                </span>
              </button>
            ))}
          </nav>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="app-topbar__left">
            <button
              type="button"
              className="app-topbar__toggle"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              {sidebarOpen ? (
                <BsTextIndentRight aria-hidden="true" />
              ) : (
                <BsTextIndentLeft aria-hidden="true" />
              )}
            </button>

            <div className="app-topbar__breadcrumbs" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, idx) => (
                <span key={crumb.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {idx > 0 && <span>/</span>}
                  {crumb.route ? (
                    <button
                      type="button"
                      className="app-topbar__crumb-btn"
                      onClick={() => onNavigate(crumb.route)}
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <span className="app-topbar__crumb-current">{crumb.label}</span>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div className="app-topbar__right">
            <StatusPill variant={AWS_CONFIG_TYPE ? 'warning' : 'info'} dot>
              {CLOUD_LABEL}
            </StatusPill>
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh backend connection & migrations"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              <StatusPill variant={backendConnected ? 'success' : 'error'} dot>
                {backendConnected ? 'Live · connected' : 'Backend offline'}
              </StatusPill>
            </button>

            <div className="app-topbar__search-wrap">
              <span className="app-topbar__search-icon">
                <Icon name="search" size={14} />
              </span>
              <input
                type="search"
                className="app-topbar__search"
                placeholder="Search migrations, tables, objects"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search migrations, tables, objects"
              />
              {searchResults.length > 0 && (
                <div className="app-topbar__search-results" role="listbox">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.label}-${idx}`}
                      type="button"
                      className="app-topbar__search-item"
                      onClick={res.action}
                    >
                      <span>
                        <strong>{res.label}</strong>
                        <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                          {res.sub}
                        </span>
                      </span>
                      <StatusPill variant="neutral">{res.type}</StatusPill>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="app-topbar__user-wrap" ref={userMenuRef}>
              <button
                type="button"
                className="app-topbar__avatar"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-label="Account menu"
                aria-expanded={userMenuOpen}
              >
                {session?.initials || 'PN'}
              </button>
              {userMenuOpen && (
                <div className="app-topbar__user-menu">
                  <div className="app-topbar__user-info">
                    <div className="app-topbar__user-name">{session?.displayName || 'Priya Nair'}</div>
                    <div className="app-topbar__user-role">{session?.role || 'Platform Admin'}</div>
                  </div>
                  <button
                    type="button"
                    className="app-sidebar__item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onSignOut();
                    }}
                  >
                    <span className="app-sidebar__item-left">
                      <Icon name="logout" size={15} />
                      <span>Sign out</span>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="app-content-stage">
          <main className="app-content">{children}</main>
          {isLoading && (
            <div className="app-content-loader" role="status" aria-live="polite" aria-label="Loading">
              <div className="app-content-loader__viewport">
                <div className="wp-fullscreen-loader__card">
                  <BouncingLoader />
                  <div className="wp-fullscreen-loader__text">{loaderMessage}</div>
                  <div className="wp-fullscreen-loader__sub">Please wait while the request completes…</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
