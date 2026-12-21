import { useCallback, useMemo } from 'react';
import { generatePath, matchPath, useLocation, useNavigate } from 'react-router-dom';

const TOP_LEVEL_ROUTES = [
  { path: '/dashboard', route: 'dashboard' },
  { path: '/migrations', route: 'migrations' },
  { path: '/approvals', route: 'approvals' },
  { path: '/connectors', route: 'connectors' },
  { path: '/rules', route: 'rules' },
  { path: '/health', route: 'health' },
];

const WORKSPACE_SEGMENT_TO_ROUTE = new Map([
  ['overview', 'overview'],
  ['configure', 'configure'],
  ['discover', 'discover'],
  ['mappings', 'analyze'],
  ['analyze', 'analyze'],
  ['quality', 'quality'],
  ['plan', 'plan'],
  ['execute', 'execute'],
  ['quarantine', 'quarantine'],
  ['metadata', 'metadata'],
  ['validate', 'validate'],
  ['report', 'report'],
]);

const ROUTE_TO_WORKSPACE_SEGMENT = new Map([
  ['overview', 'overview'],
  ['configure', 'configure'],
  ['discover', 'discover'],
  ['analyze', 'mappings'],
  ['quality', 'quality'],
  ['plan', 'plan'],
  ['execute', 'execute'],
  ['quarantine', 'quarantine'],
  ['metadata', 'metadata'],
  ['validate', 'validate'],
  ['report', 'report'],
]);

export function parseLocation(pathname = '/', search = '') {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const searchParams = new URLSearchParams(search || '');
  const tab = searchParams.get('tab');

  if (cleanPath === '/' || cleanPath === '/login') {
    return { route: 'dashboard', routeParams: {}, migrationId: null };
  }

  if (matchPath({ path: '/migrations/new', end: true }, cleanPath)) {
    return {
      route: 'configure',
      routeParams: { mode: 'new' },
      migrationId: null,
    };
  }

  for (const entry of TOP_LEVEL_ROUTES) {
    if (matchPath({ path: entry.path, end: true }, cleanPath)) {
      return {
        route: entry.route,
        routeParams: {},
        migrationId: null,
      };
    }
  }

  const workspaceWithSegment = matchPath(
    { path: '/migrations/:migrationId/:segment', end: true },
    cleanPath,
  );
  if (workspaceWithSegment) {
    const { migrationId, segment } = workspaceWithSegment.params;
    const mappedRoute = WORKSPACE_SEGMENT_TO_ROUTE.get(segment);
    if (mappedRoute) {
      const routeParams = {};
      if (tab) routeParams.tab = tab;
      return {
        route: mappedRoute,
        routeParams,
        migrationId,
      };
    }
  }

  const workspaceRoot = matchPath({ path: '/migrations/:migrationId', end: true }, cleanPath);
  if (workspaceRoot) {
    const routeParams = {};
    if (tab) routeParams.tab = tab;
    return {
      route: 'overview',
      routeParams,
      migrationId: workspaceRoot.params.migrationId,
    };
  }

  return { route: 'dashboard', routeParams: {}, migrationId: null };
}

export function buildPathForRoute(route, params = {}, migrationId = null) {
  const topLevel = TOP_LEVEL_ROUTES.find((item) => item.route === route);
  if (topLevel) {
    return topLevel.path;
  }

  if (route === 'configure' && (params?.mode === 'new' || !migrationId)) {
    return '/migrations/new';
  }

  const segment = ROUTE_TO_WORKSPACE_SEGMENT.get(route);
  if (!segment) return '/dashboard';
  if (!migrationId) return '/migrations';

  const base = generatePath('/migrations/:migrationId/:segment', {
    migrationId: String(migrationId),
    segment,
  });

  if (params?.tab) {
    const qs = new URLSearchParams({ tab: params.tab });
    return `${base}?${qs.toString()}`;
  }

  return base;
}

export function useAppNavigation(defaultMigrationIdRef) {
  const location = useLocation();
  const navigate = useNavigate();

  const current = useMemo(
    () => parseLocation(location.pathname, location.search),
    [location.pathname, location.search],
  );

  const navigateTo = useCallback(
    (nextRoute, params = {}) => {
      const targetMigrationId =
        params.migrationId || current.migrationId || defaultMigrationIdRef?.current || null;
      const nextPath = buildPathForRoute(nextRoute, params, targetMigrationId);
      const currentFull = `${location.pathname}${location.search}`;
      if (currentFull !== nextPath) {
        navigate(nextPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [current.migrationId, defaultMigrationIdRef, location.pathname, location.search, navigate],
  );

  const startNewMigration = useCallback(() => {
    navigateTo('configure', { mode: 'new' });
  }, [navigateTo]);

  return {
    ...current,
    navigateTo,
    startNewMigration,
  };
}
