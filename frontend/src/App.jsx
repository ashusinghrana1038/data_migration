import { jwtDecode } from 'jwt-decode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AWS_CONFIG_TYPE,
  CLOUD_LLM_ID,
  CLOUD_LLM_NAME,
} from './BaseUrls';
import { exchangeCognitoCode } from './auth/cognitoToken';
import { AppShell } from './components/layout/AppShell';
import { useAuth } from './hooks/useAuth';
import { useUI } from './hooks/useUI';
import { ApprovalsPage } from './pages/ApprovalsPage/ApprovalsPage';
import { DashboardPage } from './pages/DashboardPage/DashboardPage';
import { LoginPage } from './pages/LoginPage/LoginPage';
import { MigrationsPage } from './pages/MigrationsPage/MigrationsPage';
import { AnalysisPage } from './pages/MigrationWorkspace/AnalysisPage';
import { ConfigureWizardPage } from './pages/MigrationWorkspace/ConfigureWizardPage';
import { DataQualityRulesPage } from './pages/MigrationWorkspace/DataQualityRulesPage';
import { DiscoveryPage } from './pages/MigrationWorkspace/DiscoveryPage';
import { ExecutionMonitorPage } from './pages/MigrationWorkspace/ExecutionMonitorPage';
import { MigrationOverviewPage } from './pages/MigrationWorkspace/MigrationOverviewPage';
import {
  MetadataMigrationPage,
  ReportPage,
  ValidationPage,
} from './pages/MigrationWorkspace/MigrationTailPages';
import { PlanApprovalPage } from './pages/MigrationWorkspace/PlanApprovalPage';
import { QuarantinePage } from './pages/MigrationWorkspace/QuarantinePage';
import { ConnectorsPage } from './pages/PlatformPages/ConnectorsPage';
import { PlatformHealthPage } from './pages/PlatformPages/PlatformPages';
import { RulesLibraryPage } from './pages/PlatformPages/RulesLibraryPage';
import { authService } from './services/authService';
import { formatApiError, migrationApi } from './services/migrationApi';
import { ErrorBoundary } from './shared/components/ErrorBoundary';
import { mapBackendMigrationToUi } from './utils/migrationMapper';
import { buildPathForRoute, parseLocation } from './utils/router';

function App() {
  const initialLocation = useMemo(
    () => parseLocation(window.location.pathname, window.location.search),
    [],
  );
  const [session, setSession] = useState(() => authService.getSession());
  const [ssoFeedback, setSsoFeedback] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('error')
      ? { type: 'error', message: 'SSO login failed. Please try again.' }
      : null;
  });
  const [isProcessingCognito, setIsProcessingCognito] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('code')) && !params.get('error');
  });
  const [route, setRoute] = useState(initialLocation.route);
  const [routeParams, setRouteParams] = useState(initialLocation.routeParams);
  const [migrations, setMigrations] = useState([]);
  const [connectors, setConnectors] = useState([]);
  const [activeMigrationId, setActiveMigrationId] = useState(initialLocation.migrationId);
  const activeMigrationIdRef = useRef(initialLocation.migrationId);
  const [backendConnected, setBackendConnected] = useState(false);
  const [healthInfo, setHealthInfo] = useState(null);
  const [pathwaysInfo, setPathwaysInfo] = useState({
    connectors: { sources: ['snowflake'], destinations: ['databricks'] },
    pathways: [],
  });

  const {
    setUser,
    setToken,
    setUserId,
    setUserGroup,
    setUserPermissions,
    setLLMId,
    setLLMName,
    setEmail,
    logoutUser,
  } = useAuth();
  const { enqueueSnackbar, showLoader, hideLoader } = useUI();

  // Handle AWS Cognito OAuth2 authorization code redirect callback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const authError = params.get('error');

    if (authError) {
      hideLoader();
      enqueueSnackbar('SSO login failed or was cancelled. Please try again.', { variant: 'error' });
      window.history.replaceState({}, document.title, '/');
      return;
    }

    if (!code) return;

    let cancelled = false;
    (async () => {
      showLoader('Completing AWS Cognito SSO sign-in...');
      try {
        const tokens = await exchangeCognitoCode(code);
        const claims = tokens.id_token ? jwtDecode(tokens.id_token) : {};

        const result = await authService.completeSsoLogin({
          accessToken: tokens.access_token,
          idToken: tokens.id_token,
          refreshToken: tokens.refresh_token,
          claims,
          authMethod: AWS_CONFIG_TYPE ? 'aws_cognito' : 'sso',
        });

        if (cancelled) return;

        setUser(result.displayName);
        setEmail(result.email);
        setToken(tokens.id_token || tokens.access_token);
        setUserId(result.userId);
        setUserGroup('Group1');
        setUserPermissions(result.userPermissions);
        setLLMId(CLOUD_LLM_ID);
        setLLMName(CLOUD_LLM_NAME);

        window.history.replaceState({}, document.title, '/dashboard');
        setRoute('dashboard');
        setRouteParams({});
        setSession(result.session);
        enqueueSnackbar('Successfully logged in!', { variant: 'success' });
      } catch (err) {
        console.error('Cognito login failed:', err);
        if (!cancelled) {
          const msg = 'Cognito login failed. Please check your Cognito configuration and try again.';
          setSsoFeedback({ type: 'error', message: msg });
          enqueueSnackbar(msg, { variant: 'error' });
          window.history.replaceState({}, document.title, '/');
        }
      } finally {
        hideLoader();
        if (!cancelled) {
          setIsProcessingCognito(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    enqueueSnackbar,
    hideLoader,
    setEmail,
    setLLMId,
    setLLMName,
    setToken,
    setUser,
    setUserGroup,
    setUserId,
    setUserPermissions,
    showLoader,
  ]);

  const refreshBackendData = useCallback(
    async ({ silent = false } = {}) => {
      const results = await Promise.allSettled([
          migrationApi.getHealth({ skipLoader: true }),
          migrationApi.getPathways({ skipLoader: silent }),
          migrationApi.listMigrations({ skipLoader: silent }),
          migrationApi.listConnectors({}, { skipLoader: true }),
      ]);
      const [healthResult, pathwaysResult, listResult, connectorsResult] = results;

      if (healthResult.status === 'fulfilled') {
        setBackendConnected(healthResult.value?.status === 'ok');
        setHealthInfo(healthResult.value || null);
      } else {
        setBackendConnected(false);
        setHealthInfo(null);
      }

      if (pathwaysResult.status === 'fulfilled' && pathwaysResult.value) {
        setPathwaysInfo(pathwaysResult.value);
      }

      if (listResult.status === 'fulfilled') {
        const mapped = Array.isArray(listResult.value)
          ? listResult.value.map(mapBackendMigrationToUi)
          : [];
        setMigrations(mapped);
        setActiveMigrationId((prev) => {
          const preferred = activeMigrationIdRef.current || prev;
          if (preferred && mapped.some((m) => m.id === preferred)) return preferred;
          const nextId = mapped[0]?.id || null;
          activeMigrationIdRef.current = nextId;
          return nextId;
        });
      }

      if (connectorsResult.status === 'fulfilled' && Array.isArray(connectorsResult.value)) {
        setConnectors(connectorsResult.value);
      }

      const failedResult = results.find((result) => result.status === 'rejected');
      if (!silent && failedResult) {
        enqueueSnackbar(
          `Backend unavailable (localhost:8000): ${formatApiError(failedResult.reason)}`,
          { variant: 'warning' },
        );
      }
    },
    [enqueueSnackbar],
  );

  const refreshPlatformHealth = useCallback(async () => {
    try {
      const healthRes = await migrationApi.getHealth({ skipLoader: false });
      setBackendConnected(healthRes?.status === 'ok');
      setHealthInfo(healthRes || null);
    } catch (err) {
      setBackendConnected(false);
      setHealthInfo(null);
      enqueueSnackbar(
        `Unable to refresh platform health: ${formatApiError(err)}`,
        { variant: 'warning' },
      );
    }
  }, [enqueueSnackbar]);

  useEffect(() => {
    if (!session) return;
    const id = setTimeout(() => {
      void refreshBackendData({ silent: false });
    }, 0);
    return () => clearTimeout(id);
  }, [session, refreshBackendData]);

  // Sync browser URL on initial load (after OAuth params are clear) and on Back/Forward navigation
  useEffect(() => {
    if (!session || isProcessingCognito) return undefined;
    const parsed = parseLocation(window.location.pathname, window.location.search);
    if (!parsed.isCanonical) {
      const canonical = buildPathForRoute(
        parsed.route,
        parsed.routeParams,
        parsed.migrationId || activeMigrationIdRef.current,
      );
      window.history.replaceState(null, '', canonical);
    }

    const handlePopState = () => {
      const next = parseLocation(window.location.pathname, window.location.search);
      if (next.migrationId) {
        activeMigrationIdRef.current = next.migrationId;
        setActiveMigrationId(next.migrationId);
      }
      setRoute(next.route);
      setRouteParams(next.routeParams);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [session, isProcessingCognito]);

  const activeMigration = useMemo(
    () => migrations.find((m) => m.id === activeMigrationId) || migrations[0] || null,
    [migrations, activeMigrationId],
  );

  useEffect(() => {
    activeMigrationIdRef.current = activeMigration?.id || activeMigrationId || null;
  }, [activeMigration?.id, activeMigrationId]);

  // Migrations currently awaiting approval (status === 'PLANNING')
  const pendingApprovalsCount = useMemo(
    () => migrations.filter((m) => m.lifecycle === 'PLANNING').length,
    [migrations],
  );

  const handleSelectMigration = useCallback((nextId) => {
    activeMigrationIdRef.current = nextId;
    setActiveMigrationId(nextId);
  }, []);

  const handleNavigate = useCallback((nextRoute, params = {}) => {
    const targetMigrationId = params.migrationId || activeMigrationIdRef.current;
    const nextPath = buildPathForRoute(nextRoute, params, targetMigrationId);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(nextRoute);
    setRouteParams(params);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleStartNewMigration = useCallback(() => {
    handleNavigate('configure', { mode: 'new' });
  }, [handleNavigate]);

  const handleMigrationCreated = (createdBackendMigration) => {
    const mapped = mapBackendMigrationToUi(createdBackendMigration);
    activeMigrationIdRef.current = mapped.id;
    setMigrations((prev) => [mapped, ...prev.filter((m) => m.id !== mapped.id)]);
    setActiveMigrationId(mapped.id);
    setBackendConnected(true);
  };

  const handleMigrationUpdated = (updatedBackendMigration) => {
    const mapped = mapBackendMigrationToUi(updatedBackendMigration);
    setMigrations((prev) => {
      const exists = prev.some((m) => m.id === mapped.id);
      if (!exists) return [mapped, ...prev];
      return prev.map((m) => (m.id === mapped.id ? mapped : m));
    });
  };

  const handleDeleteMigration = async (migrationId) => {
    try {
      await migrationApi.deleteMigration(migrationId);
      setMigrations((prev) => {
        const next = prev.filter((m) => m.id !== migrationId);
        if (activeMigrationId === migrationId) {
          const nextId = next[0]?.id || null;
          activeMigrationIdRef.current = nextId;
          setActiveMigrationId(nextId);
        }
        return next;
      });
      enqueueSnackbar('Migration deleted.', { variant: 'success' });
      return true;
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Unable to delete migration.'), { variant: 'error' });
      return false;
    }
  };

  const handleSignOut = () => {
    logoutUser();
    setSession(null);
    setSsoFeedback(null);
    setMigrations([]);
    activeMigrationIdRef.current = null;
    setActiveMigrationId(null);
    setRoute('dashboard');
    setRouteParams({});
    window.history.replaceState(null, '', '/');
    enqueueSnackbar('Signed out successfully.', { variant: 'info' });
  };

  const breadcrumbs = useMemo(() => {
    const idLabel = activeMigration?.shortId || activeMigration?.id || 'No migration';
    switch (route) {
      case 'dashboard':
        return [{ label: 'Workspace', route: 'dashboard' }, { label: 'Dashboard' }];
      case 'migrations':
        return [{ label: 'Workspace', route: 'dashboard' }, { label: 'Migrations' }];
      case 'approvals':
        return [{ label: 'Workspace', route: 'dashboard' }, { label: 'Approvals' }];
      case 'overview':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Overview' }];
      case 'configure':
        return routeParams.mode === 'new'
          ? [{ label: 'Migrations', route: 'migrations' }, { label: 'New migration' }, { label: 'Configuration' }]
          : [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Configure' }];
      case 'discover':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Discovery' }];
      case 'analyze':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Mappings' }];
      case 'quality':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Data Quality Rules' }];
      case 'plan':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Plan & waves' }];
      case 'execute':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Execution' }];
      case 'quarantine':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Quarantine' }];
      case 'metadata':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Metadata' }];
      case 'validate':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Validate' }];
      case 'report':
        return [{ label: 'Migrations', route: 'migrations' }, { label: idLabel, route: 'overview' }, { label: 'Report' }];
      case 'rules':
        return [{ label: 'Platform' }, { label: 'Rules library' }];
      case 'connectors':
        return [{ label: 'Platform' }, { label: 'Connectors' }];
      case 'health':
        return [{ label: 'Platform' }, { label: 'Platform health' }];
      default:
        return [{ label: 'Workspace' }, { label: 'Dashboard' }];
    }
  }, [route, routeParams, activeMigration]);

  if (!session) {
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

  return (
    <AppShell
      route={route}
      isNewMigration={route === 'configure' && routeParams.mode === 'new'}
      onNavigate={handleNavigate}
      migrations={migrations}
      activeMigration={activeMigration}
      onSelectMigration={handleSelectMigration}
      pendingApprovalsCount={pendingApprovalsCount}
      breadcrumbs={breadcrumbs}
      session={session}
      backendConnected={backendConnected}
      onRefresh={() => refreshBackendData({ silent: false })}
      onSignOut={handleSignOut}
    >
      <ErrorBoundary key={`${route}-${activeMigration?.id || 'none'}`}>
      {route === 'dashboard' && (
        <DashboardPage
          migrations={migrations}
          pendingApprovalsCount={pendingApprovalsCount}
          backendConnected={backendConnected}
          healthInfo={healthInfo}
          onNavigate={handleNavigate}
          onSelectMigration={handleSelectMigration}
          onStartNewMigration={handleStartNewMigration}
          onRefresh={() => refreshBackendData({ silent: false })}
        />
      )}

      {route === 'migrations' && (
        <MigrationsPage
          migrations={migrations}
          onSelectMigration={handleSelectMigration}
          onNavigate={handleNavigate}
          onStartNewMigration={handleStartNewMigration}
          onDeleteMigration={handleDeleteMigration}
        />
      )}

      {route === 'approvals' && (
        <ApprovalsPage
          migrations={migrations}
          session={session}
          onRefresh={() => refreshBackendData({ silent: true })}
          onSelectMigration={handleSelectMigration}
          onNavigate={handleNavigate}
        />
      )}

      {route === 'overview' && (
        <MigrationOverviewPage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'configure' && (
        <ConfigureWizardPage
          key={routeParams.mode === 'new' ? 'new' : (activeMigration?.id || 'none')}
          migration={routeParams.mode === 'new' ? null : activeMigration}
          pathwaysInfo={pathwaysInfo}
          connectors={connectors}
          onNavigate={handleNavigate}
          onMigrationCreated={handleMigrationCreated}
          onMigrationUpdated={handleMigrationUpdated}
        />
      )}

      {route === 'discover' && (
        <DiscoveryPage
          key={`${activeMigration?.id || 'none'}-${routeParams.tab || 'run'}`}
          migration={activeMigration}
          initialTab={routeParams.tab || 'run'}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'analyze' && (
        <AnalysisPage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'quality' && (
        <DataQualityRulesPage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          onNavigate={handleNavigate}
        />
      )}

      {route === 'plan' && (
        <PlanApprovalPage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          session={session}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'execute' && (
        <ExecutionMonitorPage
          key={`${activeMigration?.id || 'none'}-${routeParams.tab || 'monitor'}`}
          migration={activeMigration}
          initialTab={routeParams.tab || 'monitor'}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'quarantine' && (
        <QuarantinePage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'metadata' && (
        <MetadataMigrationPage key={activeMigration?.id || 'none'} migration={activeMigration} onNavigate={handleNavigate} />
      )}

      {route === 'validate' && (
        <ValidationPage
          key={activeMigration?.id || 'none'}
          migration={activeMigration}
          onNavigate={handleNavigate}
          onRefresh={() => refreshBackendData({ silent: true })}
        />
      )}

      {route === 'report' && (
        <ReportPage key={activeMigration?.id || 'none'} migration={activeMigration} />
      )}

      {route === 'rules' && <RulesLibraryPage pathwaysInfo={pathwaysInfo} />}
      {route === 'connectors' && (
        <ConnectorsPage connectors={connectors} onConnectorsChange={setConnectors} />
      )}
      {route === 'health' && (
        <PlatformHealthPage health={healthInfo} onRefresh={refreshPlatformHealth} />
      )}
      </ErrorBoundary>
    </AppShell>
  );
}

export default App;
