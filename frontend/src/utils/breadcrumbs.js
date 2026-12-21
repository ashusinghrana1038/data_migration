export function buildBreadcrumbs(route, routeParams = {}, activeMigration = null) {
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
}
