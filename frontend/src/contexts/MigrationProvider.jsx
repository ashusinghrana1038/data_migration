import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUI } from '../hooks/useUI';
import { formatApiError, migrationApi } from '../services/migrationApi';
import { mapBackendMigrationToUi } from '../utils/migrationMapper';
import { MigrationContext } from './MigrationContext';

const DEFAULT_PATHWAYS = {
  connectors: { sources: ['snowflake'], destinations: ['databricks'] },
  pathways: [],
};

export function MigrationProvider({ children }) {
  const { session } = useAuth();
  const { enqueueSnackbar } = useUI();

  const [migrations, setMigrations] = useState([]);
  const [connectors, setConnectors] = useState([]);
  const [activeMigrationId, setActiveMigrationId] = useState(null);
  const activeMigrationIdRef = useRef(null);
  const [backendConnected, setBackendConnected] = useState(false);
  const [healthInfo, setHealthInfo] = useState(null);
  const [pathwaysInfo, setPathwaysInfo] = useState(DEFAULT_PATHWAYS);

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
    if (!session) {
      const resetId = setTimeout(() => {
        setMigrations([]);
        setConnectors([]);
        activeMigrationIdRef.current = null;
        setActiveMigrationId(null);
      }, 0);
      return () => clearTimeout(resetId);
    }

    const fetchId = setTimeout(() => {
      void refreshBackendData({ silent: false });
    }, 0);
    return () => clearTimeout(fetchId);
  }, [session, refreshBackendData]);

  const activeMigration = useMemo(
    () => migrations.find((m) => m.id === activeMigrationId) || migrations[0] || null,
    [migrations, activeMigrationId],
  );

  useEffect(() => {
    activeMigrationIdRef.current = activeMigration?.id || activeMigrationId || null;
  }, [activeMigration?.id, activeMigrationId]);

  const pendingApprovalsCount = useMemo(
    () => migrations.filter((m) => m.lifecycle === 'PLANNING').length,
    [migrations],
  );

  const selectMigration = useCallback((nextId) => {
    activeMigrationIdRef.current = nextId;
    setActiveMigrationId(nextId);
  }, []);

  const handleMigrationCreated = useCallback((createdBackendMigration) => {
    const mapped = mapBackendMigrationToUi(createdBackendMigration);
    activeMigrationIdRef.current = mapped.id;
    setMigrations((prev) => [mapped, ...prev.filter((m) => m.id !== mapped.id)]);
    setActiveMigrationId(mapped.id);
    setBackendConnected(true);
  }, []);

  const handleMigrationUpdated = useCallback((updatedBackendMigration) => {
    const mapped = mapBackendMigrationToUi(updatedBackendMigration);
    setMigrations((prev) => {
      const next = prev.some((m) => m.id === mapped.id)
        ? prev.map((m) => (m.id === mapped.id ? mapped : m))
        : [mapped, ...prev];
      return [...next].sort((a, b) => {
        const aTime = new Date(a.updated_at || a.created_at || 0).getTime();
        const bTime = new Date(b.updated_at || b.created_at || 0).getTime();
        return bTime - aTime;
      });
    });
  }, []);

  const handleDeleteMigration = useCallback(
    async (migrationId) => {
      try {
        await migrationApi.deleteMigration(migrationId);
        setMigrations((prev) => {
          const next = prev.filter((m) => m.id !== migrationId);
          if (activeMigrationIdRef.current === migrationId) {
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
    },
    [enqueueSnackbar],
  );

  const value = useMemo(
    () => ({
      migrations,
      connectors,
      setConnectors,
      activeMigrationId,
      activeMigration,
      activeMigrationIdRef,
      pendingApprovalsCount,
      backendConnected,
      healthInfo,
      pathwaysInfo,
      refreshBackendData,
      refreshPlatformHealth,
      selectMigration,
      handleMigrationCreated,
      handleMigrationUpdated,
      handleDeleteMigration,
    }),
    [
      migrations,
      connectors,
      activeMigrationId,
      activeMigration,
      pendingApprovalsCount,
      backendConnected,
      healthInfo,
      pathwaysInfo,
      refreshBackendData,
      refreshPlatformHealth,
      selectMigration,
      handleMigrationCreated,
      handleMigrationUpdated,
      handleDeleteMigration,
    ],
  );

  return <MigrationContext.Provider value={value}>{children}</MigrationContext.Provider>;
}
