const TOP_LEVEL_ROUTES = new Map([
  ['/dashboard', 'dashboard'],
  ['/migrations', 'migrations'],
  ['/approvals', 'approvals'],
  ['/connectors', 'connectors'],
  ['/rules', 'rules'],
  ['/health', 'health'],
]);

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
    return { route: 'dashboard', routeParams: {}, migrationId: null, isCanonical: cleanPath === '/dashboard' };
  }

  if (TOP_LEVEL_ROUTES.has(cleanPath)) {
    return {
      route: TOP_LEVEL_ROUTES.get(cleanPath),
      routeParams: {},
      migrationId: null,
      isCanonical: true,
    };
  }

  if (cleanPath === '/migrations/new') {
    return {
      route: 'configure',
      routeParams: { mode: 'new' },
      migrationId: null,
      isCanonical: true,
    };
  }

  const migMatch = cleanPath.match(/^\/migrations\/([^/]+)(?:\/([^/]+))?$/);
  if (migMatch) {
    const migrationId = decodeURIComponent(migMatch[1]);
    const segment = migMatch[2] || 'overview';
    const mappedRoute = WORKSPACE_SEGMENT_TO_ROUTE.get(segment);
    if (mappedRoute) {
      const routeParams = {};
      if (tab) routeParams.tab = tab;
      return {
        route: mappedRoute,
        routeParams,
        migrationId,
        isCanonical: Boolean(migMatch[2]) && segment !== 'analyze',
      };
    }
  }

  return { route: 'dashboard', routeParams: {}, migrationId: null, isCanonical: false };
}

export function buildPathForRoute(route, params = {}, migrationId = null) {
  switch (route) {
    case 'dashboard':
      return '/dashboard';
    case 'migrations':
      return '/migrations';
    case 'approvals':
      return '/approvals';
    case 'connectors':
      return '/connectors';
    case 'rules':
      return '/rules';
    case 'health':
      return '/health';
    case 'configure': {
      if (params?.mode === 'new' || !migrationId) {
        return '/migrations/new';
      }
      return `/migrations/${encodeURIComponent(migrationId)}/configure`;
    }
    default: {
      const segment = ROUTE_TO_WORKSPACE_SEGMENT.get(route);
      if (!segment) return '/dashboard';
      if (!migrationId) return '/migrations';
      const base = `/migrations/${encodeURIComponent(migrationId)}/${segment}`;
      if (params?.tab) {
        const qs = new URLSearchParams({ tab: params.tab });
        return `${base}?${qs.toString()}`;
      }
      return base;
    }
  }
}
