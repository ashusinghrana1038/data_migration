/**
 * Canonical 9-step UI migration workflow & lifecycle statuses.
 */
export const MIGRATION_STATUSES = {
  CREATED: 'CREATED',
  DISCOVERING: 'DISCOVERING',
  PLANNING: 'PLANNING',
  APPROVED: 'APPROVED',
  RUNNING: 'RUNNING',
  VALIDATING: 'VALIDATING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
};

export const MIGRATION_STAGES = [
  { step: 1, key: 'configuration', route: 'configure', shortLabel: 'Configure', label: 'Migration Configuration' },
  { step: 2, key: 'discovery', route: 'discover', shortLabel: 'Discover', label: 'Connection & Discovery' },
  { step: 3, key: 'metadata_analysis', route: 'analyze', shortLabel: 'Mappings', label: 'Metadata Analysis & Mappings' },
  { step: 4, key: 'data_quality', route: 'quality', shortLabel: 'Quality Rules', label: 'Data Quality Rules' },
  { step: 5, key: 'plan_approval', route: 'plan', shortLabel: 'Plan & waves', label: 'Migration Plan & Waves' },
  { step: 6, key: 'execution', route: 'execute', shortLabel: 'Execute', label: 'Target Prep, Extraction & Loading' },
  { step: 7, key: 'quarantine', route: 'quarantine', shortLabel: 'Quarantine', label: 'Quarantine Review' },
  { step: 8, key: 'validation', route: 'validate', shortLabel: 'Validate', label: 'Validation & Reconciliation' },
  { step: 9, key: 'completion', route: 'report', shortLabel: 'Report', label: 'Migration Completion & Report' },
];
