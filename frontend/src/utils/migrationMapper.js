const LABEL_BY_SYSTEM = {
  snowflake: 'Snowflake',
  databricks: 'Databricks',
  sql_server: 'SQL Server',
  postgresql: 'PostgreSQL',
  oracle: 'Oracle',
};

export function formatSystemName(sys) {
  const key = (sys || '').toLowerCase();
  return LABEL_BY_SYSTEM[key] || sys || 'Unknown';
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString();
}

export function mapBackendMigrationToUi(m) {
  const srcLabel = formatSystemName(m.source_type);
  const dstLabel = formatSystemName(m.destination_type);
  const lifecycle = (m.status || 'CREATED').toUpperCase();
  const currentStep = Number(m.current_step || 1);

  let progress = 0;
  if (lifecycle === 'COMPLETED') progress = 100;
  else if (lifecycle === 'FAILED' || lifecycle === 'CANCELLED') progress = Math.min(100, Math.round((currentStep / 11) * 100));
  else if (lifecycle === 'PLANNING') progress = 36;
  else if (lifecycle === 'APPROVED') progress = 42;
  else if (lifecycle === 'RUNNING') progress = Math.max(45, Math.min(88, Math.round((currentStep / 11) * 100)));
  else if (lifecycle === 'VALIDATING') progress = 92;
  else if (lifecycle === 'DISCOVERING') progress = 20;

  let activeStep = '1';
  let completedStep = 0;

  if (lifecycle === 'COMPLETED') {
    completedStep = 9;
    activeStep = '9';
  } else if (lifecycle === 'VALIDATING' || currentStep === 10) {
    completedStep = 7;
    activeStep = '8';
  } else if (lifecycle === 'RUNNING' || (currentStep >= 5 && currentStep <= 9)) {
    completedStep = 5;
    activeStep = '6';
  } else if (lifecycle === 'APPROVED') {
    completedStep = 5;
    activeStep = '6';
  } else if (lifecycle === 'PLANNING' || currentStep === 4) {
    completedStep = 4;
    activeStep = '5';
  } else if (currentStep === 3) {
    completedStep = 2;
    activeStep = '3';
  } else if (lifecycle === 'DISCOVERING' || currentStep === 2) {
    completedStep = 1;
    activeStep = '2';
  } else if (lifecycle === 'FAILED' || lifecycle === 'CANCELLED') {
    if (currentStep >= 11) {
      completedStep = 8;
      activeStep = '9';
    } else if (currentStep === 10) {
      completedStep = 7;
      activeStep = '8';
    } else if (currentStep >= 5) {
      completedStep = 5;
      activeStep = '6';
    } else if (currentStep === 4) {
      completedStep = 4;
      activeStep = '5';
    } else if (currentStep === 3) {
      completedStep = 2;
      activeStep = '3';
    } else if (currentStep === 2) {
      completedStep = 1;
      activeStep = '2';
    } else {
      completedStep = 0;
      activeStep = '1';
    }
  }

  const scopeTablesCount = Array.isArray(m.scope?.tables) ? m.scope.tables.length : 0;

  return {
    ...m,
    shortId: (m.id || '').slice(0, 8),
    source: srcLabel,
    destination: dstLabel,
    pathway: `${srcLabel} → ${dstLabel}`,
    type: m.migration_type === 'incremental' ? 'Incremental / CDC' : 'Full',
    lifecycle,
    progress,
    tables: scopeTablesCount,
    eta: lifecycle === 'COMPLETED' ? 'Done' : lifecycle === 'RUNNING' ? 'In progress' : '—',
    owner: 'Platform User',
    updated: formatRelativeTime(m.updated_at || m.created_at),
    sourceConnection: m.source_config?.account || m.source_config?.host || srcLabel,
    sourceDb: m.scope?.database || m.source_config?.database || '—',
    destConnection: m.destination_config?.host || dstLabel,
    destDb: m.destination_config?.catalog || m.destination_config?.database || '—',
    staging: m.cloud_target === 'aws' ? 'AWS S3 staging' : 'Azure ADLS staging',
    planVersion: currentStep >= 4 ? 'v1' : '—',
    completedStep,
    activeStep,
  };
}
