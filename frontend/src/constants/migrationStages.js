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
  { step: 1, key: 'configuration', label: 'Migration Configuration' },
  { step: 2, key: 'discovery', label: 'Connection & Discovery' },
  { step: 3, key: 'metadata_analysis', label: 'Metadata Analysis' },
  { step: 4, key: 'plan_approval', label: 'Migration Plan Generation' },
  { step: 5, key: 'target_prep', label: 'Target Preparation' },
  { step: 6, key: 'extraction', label: 'Data Extraction' },
  { step: 7, key: 'processing_staging', label: 'Data Processing & Transfer' },
  { step: 8, key: 'loading', label: 'Data Loading' },
  { step: 9, key: 'metadata_migration', label: 'Metadata Migration' },
  { step: 10, key: 'validation', label: 'Validation & Reconciliation' },
  { step: 11, key: 'completion', label: 'Migration Completion' },
];
