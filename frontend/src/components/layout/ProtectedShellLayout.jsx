import { useEffect, useMemo } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useMigration } from '../../hooks/useMigration';
import { ErrorBoundary } from '../../shared/components/ErrorBoundary';
import { buildBreadcrumbs } from '../../utils/breadcrumbs';
import { useAppNavigation } from '../../utils/router';
import { AppShell } from './AppShell';

/**
 * Authenticated workspace shell wrapping nested routes with sidebar, topbar, and ErrorBoundary.
 */
export function ProtectedShellLayout() {
  const { session, signOut } = useAuth();
  const {
    migrations,
    activeMigration,
    activeMigrationIdRef,
    pendingApprovalsCount,
    backendConnected,
    selectMigration,
    refreshBackendData,
  } = useMigration();
  const { route, routeParams, migrationId: urlMigrationId, navigateTo } =
    useAppNavigation(activeMigrationIdRef);

  useEffect(() => {
    if (urlMigrationId && activeMigrationIdRef.current !== urlMigrationId) {
      selectMigration(urlMigrationId);
    }
  }, [urlMigrationId, activeMigrationIdRef, selectMigration]);

  const currentMigration = useMemo(() => {
    if (urlMigrationId) {
      return migrations.find((m) => m.id === urlMigrationId) || activeMigration;
    }
    return activeMigration;
  }, [urlMigrationId, migrations, activeMigration]);

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(route, routeParams, currentMigration),
    [route, routeParams, currentMigration],
  );

  return (
    <AppShell
      route={route}
      isNewMigration={route === 'configure' && routeParams.mode === 'new'}
      onNavigate={navigateTo}
      migrations={migrations}
      activeMigration={currentMigration}
      onSelectMigration={selectMigration}
      pendingApprovalsCount={pendingApprovalsCount}
      breadcrumbs={breadcrumbs}
      session={session}
      backendConnected={backendConnected}
      onRefresh={() => refreshBackendData({ silent: false })}
      onSignOut={signOut}
    >
      <ErrorBoundary key={`${route}-${currentMigration?.id || 'none'}`}>
        <Outlet />
      </ErrorBoundary>
    </AppShell>
  );
}
