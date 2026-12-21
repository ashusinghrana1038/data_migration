import { useContext } from 'react';
import { MigrationContext } from '../contexts/MigrationContext';

export function useMigration() {
  const ctx = useContext(MigrationContext);
  if (!ctx) {
    throw new Error('useMigration must be used within a MigrationProvider');
  }
  return ctx;
}
