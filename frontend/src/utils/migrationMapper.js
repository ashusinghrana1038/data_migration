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

export function mapBackendStepToUiStep(status, currentStep) {
  const lifecycle = (status || 'CREATED').toUpperCase();
  const stepNum = Number(currentStep || 1);

  if (lifecycle === 'COMPLETED') return { uiStep: 9, completedStep: 9, activeStep: '9' };
  if (lifecycle === 'VALIDATING' || stepNum === 10) return { uiStep: 8, completedStep: 7, activeStep: '8' };
  if (lifecycle === 'RUNNING' || (stepNum >= 5 && stepNum <= 9)) return { uiStep: 6, completedStep: 5, activeStep: '6' };
  if (lifecycle === 'APPROVED') return { uiStep: 6, completedStep: 5, activeStep: '6' };
  if (lifecycle === 'PLANNING' || stepNum === 4) return { uiStep: 5, completedStep: 4, activeStep: '5' };
  if (stepNum === 3) return { uiStep: 3, completedStep: 2, activeStep: '3' };
  if (lifecycle === 'DISCOVERING' || stepNum === 2) return { uiStep: 2, completedStep: 1, activeStep: '2' };
  if (lifecycle === 'FAILED' || lifecycle === 'CANCELLED') {
    if (stepNum >= 11) return { uiStep: 9, completedStep: 8, activeStep: '9' };
    if (stepNum === 10) return { uiStep: 8, completedStep: 7, activeStep: '8' };
    if (stepNum >= 5) return { uiStep: 6, completedStep: 5, activeStep: '6' };
    if (stepNum === 4) return { uiStep: 5, completedStep: 4, activeStep: '5' };
    if (stepNum === 3) return { uiStep: 3, completedStep: 2, activeStep: '3' };
    if (stepNum === 2) return { uiStep: 2, completedStep: 1, activeStep: '2' };
  }
  return { uiStep: 1, completedStep: 0, activeStep: '1' };
}

export function mapBackendMigrationToUi(m) {
  const srcLabel = formatSystemName(m.source_type);
  const dstLabel = formatSystemName(m.destination_type);
  const lifecycle = (m.status || 'CREATED').toUpperCase();
  const currentStep = Number(m.current_step || 1);
  const { uiStep, completedStep, activeStep } = mapBackendStepToUiStep(lifecycle, currentStep);

  let progress = 0;
  if (lifecycle === 'COMPLETED') progress = 100;
  else if (lifecycle === 'FAILED' || lifecycle === 'CANCELLED') progress = Math.min(100, Math.round((uiStep / 9) * 100));
  else if (lifecycle === 'PLANNING') progress = 45;
  else if (lifecycle === 'APPROVED') progress = 55;
  else if (lifecycle === 'RUNNING') progress = Math.max(60, Math.min(85, Math.round((uiStep / 9) * 100)));
  else if (lifecycle === 'VALIDATING') progress = 92;
  else if (lifecycle === 'DISCOVERING') progress = 22;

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
    uiStep,
    completedStep,
    activeStep,
  };
}
