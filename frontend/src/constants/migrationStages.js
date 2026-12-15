/**
 * Canonical 11-step migration workflow & lifecycle statuses from the platform architecture.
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
  { step: 1, key: 'configuration', shortLabel: 'Configure', label: 'Migration Configuration' },
  { step: 2, key: 'discovery', shortLabel: 'Discovery', label: 'Connection & Discovery' },
  { step: 3, key: 'metadata_analysis', shortLabel: 'Analysis', label: 'Metadata Analysis' },
  { step: 4, key: 'plan_approval', shortLabel: 'Plan', label: 'Migration Plan Generation' },
  { step: 5, key: 'target_prep', shortLabel: 'Target Prep', label: 'Target Preparation' },
  { step: 6, key: 'extraction', shortLabel: 'Extraction', label: 'Data Extraction' },
  { step: 7, key: 'processing_staging', shortLabel: 'Staging', label: 'Data Processing & Transfer' },
  { step: 8, key: 'loading', shortLabel: 'Loading', label: 'Data Loading' },
  { step: 9, key: 'metadata_migration', shortLabel: 'Metadata', label: 'Metadata Migration' },
  { step: 10, key: 'validation', shortLabel: 'Validation', label: 'Validation & Reconciliation' },
  { step: 11, key: 'completion', shortLabel: 'Completion', label: 'Migration Completion' },
];
