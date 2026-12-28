import { Navigate, useParams, useRoutes, useSearchParams } from 'react-router-dom';
import { ProtectedShellLayout } from '../components/layout/ProtectedShellLayout';
import { useAuth } from '../hooks/useAuth';
import { useMigration } from '../hooks/useMigration';
import { ApprovalsPage } from '../pages/ApprovalsPage/ApprovalsPage';
import { DashboardPage } from '../pages/DashboardPage/DashboardPage';
import { LoginPage } from '../pages/LoginPage/LoginPage';
import { MigrationsPage } from '../pages/MigrationsPage/MigrationsPage';
import { AnalysisPage } from '../pages/MigrationWorkspace/AnalysisPage';
import { ConfigureWizardPage } from '../pages/MigrationWorkspace/ConfigureWizardPage';
import { DataQualityRulesPage } from '../pages/MigrationWorkspace/DataQualityRulesPage';
import { DiscoveryPage } from '../pages/MigrationWorkspace/DiscoveryPage';
import { ExecutionMonitorPage } from '../pages/MigrationWorkspace/ExecutionMonitorPage';
import { MigrationOverviewPage } from '../pages/MigrationWorkspace/MigrationOverviewPage';
import { MetadataMigrationPage } from '../pages/MigrationWorkspace/MigrationTailPages';
import { PlanApprovalPage } from '../pages/MigrationWorkspace/PlanApprovalPage';
import { QuarantinePage } from '../pages/MigrationWorkspace/QuarantinePage';
import { ReportPage } from '../pages/MigrationWorkspace/ReportPage';
import { ValidationPage } from '../pages/MigrationWorkspace/ValidationPage';
import { ConnectorsPage } from '../pages/PlatformPages/ConnectorsPage';
import { PlatformHealthPage } from '../pages/PlatformPages/PlatformPages';
import { PrivateRoute } from './PrivateRoute';
import { useAppNavigation } from './router';

function LoginRoute() {
  const { session, setSession, ssoFeedback, isProcessingCognito } = useAuth();

  if (session) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <LoginPage
      onAuthenticated={(nextSession) => setSession(nextSession)}
      ssoFeedback={
        isProcessingCognito
          ? { type: 'info', message: 'Completing AWS Cognito SSO sign-in…' }
          : ssoFeedback
      }
    />
  );
}

function DashboardRoute() {
  const {
    migrations,
    pendingApprovalsCount,
    backendConnected,
    healthInfo,
    activeMigrationIdRef,
    selectMigration,
    refreshBackendData,
  } = useMigration();
  const { navigateTo, startNewMigration } = useAppNavigation(activeMigrationIdRef);

  return (
    <DashboardPage
      migrations={migrations}
      pendingApprovalsCount={pendingApprovalsCount}
      backendConnected={backendConnected}
      healthInfo={healthInfo}
      onNavigate={navigateTo}
      onSelectMigration={selectMigration}
      onStartNewMigration={startNewMigration}
      onRefresh={() => refreshBackendData({ silent: false })}
    />
  );
}

function MigrationsRoute() {
  const { migrations, activeMigrationIdRef, selectMigration, handleDeleteMigration } =
    useMigration();
  const { navigateTo, startNewMigration } = useAppNavigation(activeMigrationIdRef);

  return (
    <MigrationsPage
      migrations={migrations}
      onSelectMigration={selectMigration}
      onNavigate={navigateTo}
      onStartNewMigration={startNewMigration}
      onDeleteMigration={handleDeleteMigration}
    />
  );
}

function ApprovalsRoute() {
  const { session } = useAuth();
  const { migrations, activeMigrationIdRef, selectMigration, refreshBackendData } = useMigration();
  const { navigateTo } = useAppNavigation(activeMigrationIdRef);

  return (
    <ApprovalsPage
      migrations={migrations}
      session={session}
      onRefresh={() => refreshBackendData({ silent: true })}
      onSelectMigration={selectMigration}
      onNavigate={navigateTo}
    />
  );
}

function NewMigrationRoute() {
  const { pathwaysInfo, connectors, activeMigrationIdRef, handleMigrationCreated } = useMigration();
  const { navigateTo } = useAppNavigation(activeMigrationIdRef);

  return (
    <ConfigureWizardPage
      key="new"
      migration={null}
      pathwaysInfo={pathwaysInfo}
      connectors={connectors}
      onNavigate={navigateTo}
      onMigrationCreated={handleMigrationCreated}
    />
  );
}

function WorkspaceRoute({ step }) {
  const { migrationId } = useParams();
  const [searchParams] = useSearchParams();
  const { session } = useAuth();
  const {
    migrations,
    activeMigration,
    activeMigrationIdRef,
    pathwaysInfo,
    connectors,
    refreshBackendData,
    handleMigrationCreated,
    handleMigrationUpdated,
  } = useMigration();
  const { navigateTo } = useAppNavigation(activeMigrationIdRef);

  const migration =
    (migrationId ? migrations.find((m) => m.id === migrationId) : null) || activeMigration;
  const migrationKey = migration?.id || 'none';
  const silentRefresh = () => refreshBackendData({ silent: true });

  switch (step) {
    case 'overview':
      return (
        <MigrationOverviewPage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    case 'configure':
      return (
        <ConfigureWizardPage
          key={migrationKey}
          migration={migration}
          pathwaysInfo={pathwaysInfo}
          connectors={connectors}
          onNavigate={navigateTo}
          onMigrationCreated={handleMigrationCreated}
          onMigrationUpdated={handleMigrationUpdated}
        />
      );
    case 'discover': {
      const tab = searchParams.get('tab') || 'run';
      return (
        <DiscoveryPage
          key={`${migrationKey}-${tab}`}
          migration={migration}
          initialTab={tab}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    }
    case 'analyze':
      return (
        <AnalysisPage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    case 'quality':
      return (
        <DataQualityRulesPage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
        />
      );
    case 'plan':
      return (
        <PlanApprovalPage
          key={migrationKey}
          migration={migration}
          session={session}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    case 'execute': {
      const tab = searchParams.get('tab') || 'monitor';
      return (
        <ExecutionMonitorPage
          key={`${migrationKey}-${tab}`}
          migration={migration}
          initialTab={tab}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    }
    case 'quarantine':
      return (
        <QuarantinePage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    case 'metadata':
      return (
        <MetadataMigrationPage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
        />
      );
    case 'validate':
      return (
        <ValidationPage
          key={migrationKey}
          migration={migration}
          onNavigate={navigateTo}
          onRefresh={silentRefresh}
        />
      );
    case 'report':
      return <ReportPage key={migrationKey} migration={migration} />;
    default:
      return <Navigate to="/dashboard" replace />;
  }
}

function ConnectorsRoute() {
  const { connectors, setConnectors } = useMigration();
  return <ConnectorsPage connectors={connectors} onConnectorsChange={setConnectors} />;
}

function HealthRoute() {
  const { healthInfo, refreshPlatformHealth } = useMigration();
  return <PlatformHealthPage health={healthInfo} onRefresh={refreshPlatformHealth} />;
}

export default function AppRoutes() {
  return useRoutes([
    { path: '/', element: <LoginRoute /> },
    { path: '/login', element: <LoginRoute /> },
    {
      element: <PrivateRoute />,
      children: [
        {
          element: <ProtectedShellLayout />,
          children: [
            { path: '/dashboard', element: <DashboardRoute /> },
            { path: '/migrations', element: <MigrationsRoute /> },
            { path: '/migrations/new', element: <NewMigrationRoute /> },
            {
              path: '/migrations/:migrationId',
              children: [
                { index: true, element: <Navigate to="overview" replace /> },
                { path: 'overview', element: <WorkspaceRoute step="overview" /> },
                { path: 'configure', element: <WorkspaceRoute step="configure" /> },
                { path: 'discover', element: <WorkspaceRoute step="discover" /> },
                { path: 'mappings', element: <WorkspaceRoute step="analyze" /> },
                { path: 'analyze', element: <Navigate to="../mappings" replace /> },
                { path: 'quality', element: <WorkspaceRoute step="quality" /> },
                { path: 'plan', element: <WorkspaceRoute step="plan" /> },
                { path: 'execute', element: <WorkspaceRoute step="execute" /> },
                { path: 'quarantine', element: <WorkspaceRoute step="quarantine" /> },
                { path: 'metadata', element: <WorkspaceRoute step="metadata" /> },
                { path: 'validate', element: <WorkspaceRoute step="validate" /> },
                { path: 'report', element: <WorkspaceRoute step="report" /> },
              ],
            },
            { path: '/approvals', element: <ApprovalsRoute /> },
            { path: '/connectors', element: <ConnectorsRoute /> },
            { path: '/health', element: <HealthRoute /> },
            { path: '*', element: <Navigate to="/dashboard" replace /> },
          ],
        },
      ],
    },
    { path: '*', element: <Navigate to="/" replace /> },
  ]);
}
