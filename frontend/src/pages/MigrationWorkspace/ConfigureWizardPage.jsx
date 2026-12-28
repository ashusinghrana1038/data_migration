import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AWS_CONFIG_TYPE } from '../../BaseUrls';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { BouncingLoader } from '../../shared/components/BouncingLoader';
import { Icon } from '../../shared/components/Icons';
import { StatusPill } from '../../shared/components/StatusPill';
import { formatSystemName } from '../../utils/migrationMapper';

export function ConfigureWizardPage({
  migration,
  pathwaysInfo,
  connectors: initialConnectors = [],
  onNavigate,
  onMigrationCreated,
  onMigrationUpdated,
}) {
  const isEditing = Boolean(migration?.id);
  const [subStep, setSubStep] = useState(1);
  const [fetchedConnectors, setFetchedConnectors] = useState(null);
  const availableConnectors = useMemo(
    () => fetchedConnectors ?? initialConnectors,
    [fetchedConnectors, initialConnectors],
  );
  const [catalogDbs, setCatalogDbs] = useState([]);
  const [catalogSchemas, setCatalogSchemas] = useState([]);
  const [catalogTables, setCatalogTables] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [schemasLoading, setSchemasLoading] = useState(false);
  const lastSchemaFetchKey = useRef('');
  const { enqueueSnackbar } = useUI();

  // Sub-step 1 state
  const [migrationName, setMigrationName] = useState(migration?.name || 'Snowflake_to_Databricks');
  const [sourceType, setSourceType] = useState(migration?.source_type || 'snowflake');
  const [destType, setDestType] = useState(migration?.destination_type || 'databricks');
  const [cloudTarget, setCloudTarget] = useState(
    migration?.cloud_target || (AWS_CONFIG_TYPE ? 'aws' : 'azure'),
  );
  const [sourceConnectionId, setSourceConnectionId] = useState(
    migration?.source_connection_id || '',
  );
  const [destinationConnectionId, setDestinationConnectionId] = useState(
    migration?.destination_connection_id || '',
  );

  // Source config fields (Snowflake defaults)
  const [srcAccount, setSrcAccount] = useState(migration?.source_config?.account || '');
  const [srcUser, setSrcUser] = useState(migration?.source_config?.user || '');
  const [srcWarehouse, setSrcWarehouse] = useState(migration?.source_config?.warehouse || '');
  const [srcRole, setSrcRole] = useState(migration?.source_config?.role || '');
  const [srcPasswordRef, setSrcPasswordRef] = useState(
    migration?.source_config?.password || '',
  );
  const [sourceDb, setSourceDb] = useState(
    migration?.scope?.database || migration?.source_config?.database || '',
  );

  // Destination config fields (Databricks defaults)
  const [dstHost, setDstHost] = useState(migration?.destination_config?.host || '');
  const [dstTokenRef, setDstTokenRef] = useState(
    migration?.destination_config?.token || '',
  );
  const [dstCatalog, setDstCatalog] = useState(
    migration?.destination_config?.database || migration?.destination_config?.catalog || '',
  );
  const [dstSchema, setDstSchema] = useState(migration?.destination_config?.schema || '');
  const [dstDatabases, setDstDatabases] = useState([]);
  const [dstDatabasesLoading, setDstDatabasesLoading] = useState(false);
  const [dstSchemas, setDstSchemas] = useState([]);
  const [dstSchemasLoading, setDstSchemasLoading] = useState(false);
  const [isCustomTargetSchema, setIsCustomTargetSchema] = useState(false);
  const [isCustomTargetDb, setIsCustomTargetDb] = useState(false);
  const [dstWarehouseId, setDstWarehouseId] = useState(
    migration?.destination_config?.sql_warehouse_id || '',
  );
  const userTouchedSource = useRef(false);
  const userTouchedDest = useRef(false);
  const [srcConnResult, setSrcConnResult] = useState(null);
  const [dstConnResult, setDstConnResult] = useState(null);
  const [testingSrcConn, setTestingSrcConn] = useState(false);
  const [testingDstConn, setTestingDstConn] = useState(false);

  const applySourceConnector = useCallback((conn) => {
    setSrcConnResult(null);
    if (!conn) {
      setSourceConnectionId('');
      setSrcAccount('');
      setSrcUser('');
      setSrcWarehouse('');
      setSrcRole('');
      setSourceDb('');
      setSrcPasswordRef('');
      return;
    }
    const cfg = conn.config || {};
    setSourceConnectionId(conn.id);
    setSourceType(conn.connector_type || 'snowflake');
    setSourceDb(cfg.database || '');
    setCatalogDbs([]);
    setCatalogSchemas([]);
    setCatalogTables([]);
    lastSchemaFetchKey.current = '';
  }, []);

  const applyDestinationConnector = useCallback((conn) => {
    setDstConnResult(null);
    if (!conn) {
      setDestinationConnectionId('');
      setDstHost('');
      setDstCatalog('');
      setDstWarehouseId('');
      setDstTokenRef('');
      return;
    }
    setDestinationConnectionId(conn.id);
    setDestType(conn.connector_type || 'databricks');
    const cfg = conn.config || {};
    setDstCatalog(cfg.database || cfg.catalog || '');
    setDstSchema(cfg.schema || '');
    setDstDatabases([]);
    setDstSchemas([]);
    setIsCustomTargetDb(false);
  }, []);

  useEffect(() => {
    if (!destinationConnectionId || !dstCatalog) {
      setDstSchemas([]);
      return undefined;
    }
    let cancelled = false;
    setDstSchemasLoading(true);
    (async () => {
      try {
        const res = await migrationApi.listConnectorSchemas(destinationConnectionId, dstCatalog, {
          skipLoader: true,
        });
        if (!cancelled) {
          setDstSchemas(Array.isArray(res?.schemas) ? res.schemas : []);
        }
      } catch {
        if (!cancelled) setDstSchemas([]);
      } finally {
        if (!cancelled) setDstSchemasLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [destinationConnectionId, dstCatalog]);

  useEffect(() => {
    if (!destinationConnectionId) return undefined;
    let cancelled = false;
    setDstDatabasesLoading(true);
    (async () => {
      try {
        const res = await migrationApi.listConnectorDatabases(destinationConnectionId, {
          skipLoader: true,
        });
        if (!cancelled) {
          const list = Array.isArray(res?.databases) ? res.databases : [];
          setDstDatabases(list);
          if (!dstCatalog && res?.default) {
            setDstCatalog(res.default);
          }
        }
      } catch {
        if (!cancelled) setDstDatabases([]);
      } finally {
        if (!cancelled) setDstDatabasesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [destinationConnectionId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await migrationApi.listConnectors({}, { skipLoader: true });
        if (!cancelled && Array.isArray(list)) {
          setFetchedConnectors(list);
        }
      } catch {
        // ignore if backend offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const savedSourceConnectors = useMemo(
    () => availableConnectors,
    [availableConnectors],
  );
  const savedDestConnectors = useMemo(
    () => availableConnectors,
    [availableConnectors],
  );

  useEffect(() => {
    if (isEditing) return;
    if (!userTouchedSource.current && !sourceConnectionId && savedSourceConnectors.length > 0) {
      const preferred =
        savedSourceConnectors.find((c) => c.connector_type === sourceType) ||
        savedSourceConnectors[0];
      applySourceConnector(preferred);
    }
    if (!userTouchedDest.current && !destinationConnectionId && savedDestConnectors.length > 0) {
      const preferred =
        savedDestConnectors.find((c) => c.connector_type === destType) ||
        savedDestConnectors[0];
      applyDestinationConnector(preferred);
    }
  }, [
    isEditing,
    savedSourceConnectors,
    savedDestConnectors,
    sourceConnectionId,
    destinationConnectionId,
    sourceType,
    destType,
    applySourceConnector,
    applyDestinationConnector,
  ]);

  // Sub-step 2 state (Scope)
  const [schemasInput, setSchemasInput] = useState(
    (migration?.scope?.schemas || []).join(', '),
  );
  const [tablesInput, setTablesInput] = useState(
    (migration?.scope?.tables || []).join(', '),
  );
  const [migrateSchema, setMigrateSchema] = useState(migration?.migrate_schema ?? true);
  const [migrateData, setMigrateData] = useState(migration?.migrate_data ?? true);

  // Sub-step 3 state (Mode)
  const [migrationType, setMigrationType] = useState(migration?.migration_type || 'full');
  const [autoPrepare, setAutoPrepare] = useState(false);

  // AI NL-to-Config assistant
  const [promptInput, setPromptInput] = useState('');
  const [userPromptText, setUserPromptText] = useState('');

  useEffect(() => {
    if (subStep !== 1 || catalogDbs.length > 0) return undefined;
    let cancelled = false;
    setCatalogLoading(true);
    (async () => {
      try {
        const dbRes = await migrationApi.browseCatalog(
          {
            source_type: sourceType,
            cloud_target: cloudTarget,
            ...(sourceConnectionId ? { source_connection_id: sourceConnectionId } : {}),
          },
          { skipLoader: true },
        );
        if (!cancelled) {
          setCatalogDbs(dbRes.databases || []);
        }
      } catch {
        // user can still type manually if catalog browse fails
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [subStep, sourceType, cloudTarget, sourceConnectionId]);

  useEffect(() => {
    if (subStep !== 1 || !sourceDb) return;
    const fetchKey = `${sourceType}|${cloudTarget}|${sourceConnectionId}|${sourceDb}`;
    if (lastSchemaFetchKey.current === fetchKey) return;
    lastSchemaFetchKey.current = fetchKey;

    let cancelled = false;
    (async () => {
      setSchemasLoading(true);
      try {
        const schRes = await migrationApi.browseCatalog(
          {
            source_type: sourceType,
            cloud_target: cloudTarget,
            database: sourceDb,
            ...(sourceConnectionId ? { source_connection_id: sourceConnectionId } : {}),
          },
          { skipLoader: true },
        );
        if (!cancelled) {
          setCatalogSchemas(schRes.schemas || []);
        }
      } catch (err) {
        if (!cancelled) {
          enqueueSnackbar(formatApiError(err, 'Unable to load schemas.'), { variant: 'warning' });
        }
      } finally {
        if (!cancelled) setSchemasLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [subStep, sourceDb, sourceType, cloudTarget, sourceConnectionId, enqueueSnackbar]);

  const parsedSchemas = useMemo(
    () =>
      schemasInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [schemasInput],
  );

  const parsedTables = useMemo(
    () =>
      tablesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [tablesInput],
  );

  const requestPayload = useMemo(() => {
    const sourceConfig = {
      ...(srcAccount ? { account: srcAccount } : {}),
      ...(srcUser ? { user: srcUser } : {}),
      ...(srcWarehouse ? { warehouse: srcWarehouse } : {}),
      ...(srcRole ? { role: srcRole } : {}),
      ...(sourceDb ? { database: sourceDb } : {}),
      ...(srcPasswordRef ? { password: srcPasswordRef } : {}),
    };

    const destConfig = {
      ...(dstHost ? { host: dstHost } : {}),
      ...(dstTokenRef ? { token: dstTokenRef } : {}),
      ...(dstCatalog
        ? destType === 'snowflake'
          ? { database: dstCatalog }
          : { catalog: dstCatalog }
        : {}),
      ...(dstWarehouseId ? { sql_warehouse_id: dstWarehouseId } : {}),
    };

    return {
      name: migrationName,
      source_type: sourceType,
      destination_type: destType,
      source_config: sourceConnectionId
        ? (sourceDb ? { database: sourceDb } : {})
        : sourceConfig,
      destination_config: destinationConnectionId
        ? {
          ...(dstCatalog
            ? destType === 'snowflake'
              ? { database: dstCatalog }
              : { catalog: dstCatalog }
            : {}),
          ...(dstSchema ? { schema: dstSchema } : {}),
        }
        : destConfig,
      scope: {
        database: sourceDb,
        schemas: parsedSchemas,
        tables: parsedTables,
      },
      migration_type: migrationType,
      migrate_schema: migrateSchema,
      migrate_data: migrateData,
      cloud_target: cloudTarget,
      source_connection_id: sourceConnectionId || null,
      destination_connection_id: destinationConnectionId || null,
      auto_prepare: autoPrepare,
    };
  }, [
    srcAccount,
    srcUser,
    srcWarehouse,
    srcRole,
    sourceDb,
    srcPasswordRef,
    dstHost,
    dstTokenRef,
    dstCatalog,
    dstWarehouseId,
    migrationName,
    sourceType,
    destType,
    parsedSchemas,
    parsedTables,
    migrationType,
    migrateSchema,
    migrateData,
    cloudTarget,
    sourceConnectionId,
    destinationConnectionId,
    dstSchema,
    autoPrepare,
  ]);

  const handleTestConnectorSide = async (side) => {
    const isSource = side === 'source';
    const setBusy = isSource ? setTestingSrcConn : setTestingDstConn;
    const setResult = isSource ? setSrcConnResult : setDstConnResult;
    const touched = isSource ? userTouchedSource.current : userTouchedDest.current;

    setBusy(true);
    setResult(null);
    try {
      let res;
      if (isEditing && !touched) {
        res = isSource
          ? await migrationApi.testMigrationSourceConnection(migration.id)
          : await migrationApi.testMigrationDestinationConnection(migration.id);
      } else {
        const payload = isSource
          ? {
              connection_id: sourceConnectionId || null,
              connector_type: sourceType,
              cloud_target: cloudTarget,
              config: requestPayload.source_config,
            }
          : {
              connection_id: destinationConnectionId || null,
              connector_type: destType,
              cloud_target: cloudTarget,
              config: requestPayload.destination_config,
            };
        res = isSource
          ? await migrationApi.testSourceConnector(payload)
          : await migrationApi.testDestinationConnector(payload);
      }

      const ok = res?.ok !== false && res?.status === 'connected';
      setResult({
        ok,
        status: res?.status || (ok ? 'connected' : 'failed'),
        message:
          res?.message ||
          (ok
            ? `${isSource ? 'Source' : 'Target'} connector connected.`
            : `${isSource ? 'Source' : 'Target'} connection failed.`),
      });
      enqueueSnackbar(
        res?.message ||
          (ok
            ? `${isSource ? 'Source' : 'Target'} connector verified.`
            : `${isSource ? 'Source' : 'Target'} connection failed.`),
        { variant: ok ? 'success' : 'error' },
      );
    } catch (err) {
      const msg = formatApiError(err, `${isSource ? 'Source' : 'Target'} connection failed.`);
      setResult({ ok: false, status: 'failed', message: msg });
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!migrationName.trim()) {
      enqueueSnackbar('Migration name is required.', { variant: 'warning' });
      return;
    }

    try {
      if (isEditing) {
        const updated = await migrationApi.updateMigration(migration.id, {
          name: requestPayload.name,
          source_connection_id: requestPayload.source_connection_id,
          destination_connection_id: requestPayload.destination_connection_id,
          source_config: requestPayload.source_config,
          destination_config: requestPayload.destination_config,
          scope: requestPayload.scope,
          migration_type: requestPayload.migration_type,
          migrate_schema: requestPayload.migrate_schema,
          migrate_data: requestPayload.migrate_data,
          cloud_target: requestPayload.cloud_target,
        });
        if (onMigrationUpdated) onMigrationUpdated(updated);
        enqueueSnackbar('Migration configuration updated.', { variant: 'success' });
        onNavigate('overview');
      } else {
        const created = await migrationApi.createMigration(requestPayload);
        if (onMigrationCreated) onMigrationCreated(created);
        enqueueSnackbar(
          created.status === 'PLANNING'
            ? 'Migration created, discovered, analyzed, and plan generated!'
            : `Migration created (${created.status}).`,
          { variant: 'success' },
        );
        onNavigate(created.status === 'PLANNING' ? 'analyze' : 'discover');
      }
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to save migration.'), { variant: 'error' });
    }
  };

  const handleSendPrompt = (e) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text) return;
    setUserPromptText(text);
    const lower = text.toLowerCase();
    if (lower.includes('incremental') || lower.includes('cdc')) setMigrationType('incremental');
    if (lower.includes('full')) setMigrationType('full');
    if (lower.includes('aws')) setCloudTarget('aws');
    if (lower.includes('azure')) setCloudTarget('azure');
    setPromptInput('');
    enqueueSnackbar('Updated draft configuration from prompt.', { variant: 'info' });
  };

  const sources = pathwaysInfo?.connectors?.sources || ['snowflake'];
  const destinations = pathwaysInfo?.connectors?.destinations || ['databricks'];

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            STEP 1 OF 9 · {'NEW MIGRATION CONFIGURATION'}
          </div>
          <h1 className="wp-page-title">
            {subStep === 1
              ? isEditing
                ? `Configure ${migration.name}`
                : 'New migration'
              : subStep === 2
                ? 'Configure target'
                : 'Mode, rules and review'}
          </h1>
          <p className="wp-page-subtitle">
            Select configured connectors from the database, or enter custom connection credentials with secret references.
          </p>
        </div>
        <div className="wp-header-actions">
          {subStep > 1 && (
            <button type="button" className="wp-btn wp-btn--secondary" onClick={() => setSubStep(subStep - 1)}>
              Back
            </button>
          )}
          {subStep < 3 ? (
            <button type="button" className="wp-btn wp-btn--primary" onClick={() => setSubStep(subStep + 1)}>
              Continue
            </button>
          ) : (
            <button type="button" className="wp-btn wp-btn--primary" onClick={handleSubmit}>
              {isEditing
                ? 'Save changes'
                : autoPrepare
                  ? 'Create & prepare plan'
                  : 'Create migration'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-stepper */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {[
          { num: 1, label: 'Source & scope' },
          { num: 2, label: 'Target' },
          { num: 3, label: 'Options & review' },
        ].map((step) => {
          const isCurrent = subStep === step.num;
          const isDone = subStep > step.num;
          return (
            <button
              key={step.num}
              type="button"
              onClick={() => setSubStep(step.num)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 14px',
                borderRadius: 'var(--radius-lg)',
                background: '#ffffff',
                border: isCurrent ? '1.5px solid var(--color-brand-primary)' : '1px solid var(--color-border-light)',
                cursor: 'pointer',
                fontWeight: isCurrent ? 600 : 500,
                fontSize: '0.8375rem',
                color: 'var(--color-text-primary)',
              }}
            >
              <span
                className={`app-step-badge ${isDone ? 'app-step-badge--done' : isCurrent ? 'app-step-badge--active' : 'app-step-badge--pending'}`}
                style={isCurrent ? { background: 'var(--color-brand-primary)', color: '#fff' } : undefined}
              >
                {step.num}
              </span>
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>

      {subStep === 1 && (
        <div className="wp-grid-main-aside">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="wp-card">
              <h2 className="wp-card-title" style={{ marginBottom: 14 }}>Migration & Cloud Target</h2>
              <div className="wp-grid-2">
                <div>
                  <label className="input-field__label" htmlFor="cfg-name">Migration name</label>
                  <input
                    id="cfg-name"
                    className="wp-input"
                    value={migrationName}
                    onChange={(e) => setMigrationName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="input-field__label" htmlFor="cfg-cloud">Cloud execution plane</label>
                  <select
                    id="cfg-cloud"
                    className="wp-select"
                    value={cloudTarget}
                    onChange={(e) => setCloudTarget(e.target.value)}
                  >
                    <option value="azure">Azure (ADLS Gen2 / Key Vault)</option>
                    <option value="aws">AWS (S3 / Secrets Manager)</option>
                  </select>
                </div>
              </div>
            </section>

            <section className="wp-card">
              <div className="wp-card-header">
                <div>
                  <h2 className="wp-card-title">Source connector</h2>
                  <p className="wp-card-subtitle">Pick a saved connection from Connectors or configure manually</p>
                </div>
                <StatusPill variant="info">{sourceType}</StatusPill>
              </div>
              <div style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="input-field__label" htmlFor="src-saved-conn" style={{ marginBottom: 0 }}>
                    Saved source connection
                  </label>
                  <button
                    type="button"
                    className="wp-btn wp-btn--secondary wp-btn--sm"
                    onClick={() => onNavigate('connectors')}
                  >
                    Manage connectors
                  </button>
                </div>
                <select
                  id="src-saved-conn"
                  className="wp-select"
                  value={sourceConnectionId}
                  onChange={(e) => {
                    userTouchedSource.current = true;
                    const id = e.target.value;
                    if (!id) {
                      applySourceConnector(null);
                      return;
                    }
                    const selected = savedSourceConnectors.find((c) => c.id === id);
                    applySourceConnector(selected || null);
                  }}
                >
                  <option value="">Custom / Manual configuration</option>
                  {savedSourceConnectors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatSystemName(c.connector_type)})
                    </option>
                  ))}
                </select>
              </div>
              {!sourceConnectionId && (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                    {sources.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`wp-filter-pill ${sourceType === s ? 'is-active' : ''}`}
                        onClick={() => setSourceType(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="wp-grid-2">
                    <div>
                      <label className="input-field__label" htmlFor="src-account">Account / Host (optional)</label>
                      <input id="src-account" className="wp-input" placeholder="e.g. nwc55683.us-east-1" value={srcAccount} onChange={(e) => setSrcAccount(e.target.value)} />
                    </div>
                    <div>
                      <label className="input-field__label" htmlFor="src-db">Database</label>
                      <input id="src-db" className="wp-input" value={sourceDb} onChange={(e) => setSourceDb(e.target.value)} />
                    </div>
                    <div>
                      <label className="input-field__label" htmlFor="src-user">User (optional)</label>
                      <input id="src-user" className="wp-input" value={srcUser} onChange={(e) => setSrcUser(e.target.value)} />
                    </div>
                    <div>
                      <label className="input-field__label" htmlFor="src-wh">Warehouse (optional)</label>
                      <input id="src-wh" className="wp-input" value={srcWarehouse} onChange={(e) => setSrcWarehouse(e.target.value)} />
                    </div>
                    <div>
                      <label className="input-field__label" htmlFor="src-role">Role (optional)</label>
                      <input id="src-role" className="wp-input" value={srcRole} onChange={(e) => setSrcRole(e.target.value)} />
                    </div>
                    <div>
                      <label className="input-field__label" htmlFor="src-pass">Password secret ref</label>
                      <input id="src-pass" className="wp-input wp-mono" placeholder="env:SNOWFLAKE_PASSWORD" value={srcPasswordRef} onChange={(e) => setSrcPasswordRef(e.target.value)} />
                    </div>
                  </div>
                </>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
                <button
                  type="button"
                  className="wp-btn wp-btn--primary"
                  disabled={testingSrcConn}
                  onClick={() => handleTestConnectorSide('source')}
                >
                  {testingSrcConn ? 'Connecting source...' : 'Test source'}
                </button>
                {srcConnResult && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <StatusPill variant={srcConnResult.ok ? 'success' : 'error'} dot>
                      {srcConnResult.status}
                    </StatusPill>
                    <span
                      style={{
                        fontSize: '0.8rem',
                        color: srcConnResult.ok ? 'var(--color-success)' : 'var(--color-error)',
                      }}
                    >
                      {srcConnResult.message}
                    </span>
                  </div>
                )}
              </div>
            </section>
          </div>
          <div style={{ gridColumn: '1 / -1', marginTop: 4 }} className="wp-grid-main-aside">
            <div>
              <section className="wp-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <h2 className="wp-card-title" style={{ margin: 0 }}>Database, schemas & tables</h2>
                  {catalogLoading && (
                    <BouncingLoader size="sm" label="Loading catalog" />
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <label className="input-field__label" htmlFor="scope-db">Source database</label>
                    {catalogDbs.length > 0 ? (
                      <select
                        id="scope-db"
                        className="wp-select"
                        value={sourceDb}
                        onChange={(e) => {
                          const dbName = e.target.value;
                          setSourceDb(dbName);
                          setSchemasInput('');
                          setTablesInput('');
                          setCatalogSchemas([]);
                          setCatalogTables([]);
                          lastSchemaFetchKey.current = '';
                        }}
                      >
                        <option value="">Select database...</option>
                        {catalogDbs.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    ) : (
                      <input
                        id="scope-db"
                        className="wp-input"
                        placeholder={catalogLoading ? 'Loading databases...' : 'Select or enter database'}
                        value={sourceDb}
                        onChange={(e) => setSourceDb(e.target.value)}
                      />
                    )}
                  </div>
                  <div>
                    <label className="input-field__label" htmlFor="scope-schemas">Schemas (comma-separated)</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        id="scope-schemas"
                        className="wp-input wp-mono"
                        style={{ flex: 1 }}
                        placeholder="APP, PUBLIC"
                        value={schemasInput}
                        onChange={(e) => setSchemasInput(e.target.value)}
                      />
                      {schemasLoading && (
                        <BouncingLoader size="sm" label="Loading schemas" />
                      )}
                    </div>
                    {catalogSchemas.length > 0 && (
                      <div className="wp-filter-pills" style={{ marginTop: 6 }}>
                        {catalogSchemas.map((s) => {
                          const active = parsedSchemas.includes(s);
                          return (
                            <button
                              key={s}
                              type="button"
                              className={`wp-filter-pill ${active ? 'is-active' : ''}`}
                              style={{ height: 24, fontSize: '0.72rem', padding: '0 8px' }}
                              onClick={async () => {
                                const next = active ? parsedSchemas.filter((x) => x !== s) : [...parsedSchemas, s];
                                setSchemasInput(next.join(', '));
                                if (!active && sourceDb) {
                                  const tblRes = await migrationApi.browseCatalog(
                                    {
                                      source_type: sourceType,
                                      cloud_target: cloudTarget,
                                      database: sourceDb,
                                      schema: s,
                                      ...(sourceConnectionId ? { source_connection_id: sourceConnectionId } : {}),
                                    },
                                    { skipLoader: true },
                                  );
                                  setCatalogTables((prev) => Array.from(new Set([...prev, ...(tblRes.tables || [])])));
                                }
                              }}
                            >
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="input-field__label" htmlFor="scope-tables">Specific tables (optional, leave empty for all tables in schemas)</label>
                    <input id="scope-tables" className="wp-input wp-mono" placeholder="CUSTOMERS, ORDERS" value={tablesInput} onChange={(e) => setTablesInput(e.target.value)} />
                    {catalogTables.length > 0 && (
                      <div className="wp-filter-pills" style={{ marginTop: 6 }}>
                        {catalogTables.map((t) => {
                          const active = parsedTables.includes(t);
                          return (
                            <button
                              key={t}
                              type="button"
                              className={`wp-filter-pill ${active ? 'is-active' : ''}`}
                              style={{ height: 24, fontSize: '0.72rem', padding: '0 8px' }}
                              onClick={() => {
                                const next = active ? parsedTables.filter((x) => x !== t) : [...parsedTables, t];
                                setTablesInput(next.join(', '));
                              }}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {subStep === 2 && (
        <div>
          <section className="wp-card">
            <div className="wp-card-header">
              <div>
                <h2 className="wp-card-title">Destination connector</h2>
                <p className="wp-card-subtitle">Pick a saved connection from Connectors or configure manually</p>
              </div>
              <StatusPill variant="info">{destType}</StatusPill>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label className="input-field__label" htmlFor="dst-saved-conn">
                Saved destination connection
              </label>
              <select
                id="dst-saved-conn"
                className="wp-select"
                value={destinationConnectionId}
                onChange={(e) => {
                  userTouchedDest.current = true;
                  const id = e.target.value;
                  if (!id) {
                    applyDestinationConnector(null);
                    return;
                  }
                  const selected = savedDestConnectors.find((c) => c.id === id);
                  applyDestinationConnector(selected || null);
                }}
              >
                <option value="">Custom / Manual configuration</option>
                {savedDestConnectors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatSystemName(c.connector_type)})
                  </option>
                ))}
              </select>
              {destinationConnectionId && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label className="input-field__label" htmlFor="dst-target-db" style={{ marginBottom: 4 }}>
                      {destType === 'snowflake' ? 'Target Database' : 'Target Catalog'}
                    </label>
                    {dstDatabasesLoading && (
                      <BouncingLoader size="sm" label="Loading target databases" />
                    )}
                  </div>
                  {dstDatabases.length > 0 && !isCustomTargetDb ? (
                    <select
                      id="dst-target-db"
                      className="wp-select"
                      value={dstCatalog}
                      disabled={dstDatabasesLoading}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__CUSTOM__') {
                          setIsCustomTargetDb(true);
                          setDstCatalog('');
                          return;
                        }
                        setDstCatalog(val);
                      }}
                    >
                      <option value="">
                        {destType === 'snowflake' ? 'Select target database...' : 'Select target catalog...'}
                      </option>
                      {dstCatalog && !dstDatabases.includes(dstCatalog) && (
                        <option value={dstCatalog}>{dstCatalog}</option>
                      )}
                      {dstDatabases.map((dbName) => (
                        <option key={dbName} value={dbName}>
                          {dbName}
                        </option>
                      ))}
                      <option value="__CUSTOM__">
                        {destType === 'snowflake'
                          ? '+ Enter custom / new database...'
                          : '+ Enter custom / new catalog...'}
                      </option>
                    </select>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        id="dst-target-db"
                        className="wp-input"
                        style={{ flex: 1 }}
                        placeholder={
                          dstDatabasesLoading
                            ? 'Loading databases...'
                            : destType === 'snowflake'
                              ? 'Select or type new database (e.g. DEPAI_TARGET)'
                              : 'Select or type new catalog (e.g. dep_dev_databricks)'
                        }
                        value={dstCatalog}
                        onChange={(e) => setDstCatalog(e.target.value)}
                      />
                      {dstDatabases.length > 0 && (
                        <button
                          type="button"
                          className="wp-btn wp-btn--secondary wp-btn--sm"
                          onClick={() => setIsCustomTargetDb(false)}
                        >
                          Choose from list
                        </button>
                      )}
                    </div>
                  )}
                  <div style={{ marginTop: 10 }}>
                    <label className="input-field__label" htmlFor="dst-target-schema">
                      Target Schema (optional)
                    </label>
                    {dstSchemas.length > 0 && !isCustomTargetSchema ? (
                      <select
                        id="dst-target-schema"
                        className="wp-select"
                        value={dstSchema}
                        disabled={dstSchemasLoading}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomTargetSchema(true);
                            setDstSchema('');
                            return;
                          }
                          setDstSchema(val);
                        }}
                      >
                        <option value="">Select target schema (optional)...</option>
                        {dstSchema && !dstSchemas.includes(dstSchema) && (
                          <option value={dstSchema}>{dstSchema}</option>
                        )}
                        {dstSchemas.map((sName) => (
                          <option key={sName} value={sName}>
                            {sName}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Enter custom / new schema...</option>
                      </select>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          id="dst-target-schema"
                          className="wp-input"
                          style={{ flex: 1 }}
                          placeholder={
                            dstSchemasLoading
                              ? 'Loading schemas...'
                              : 'Type new schema (e.g. app)'
                          }
                          value={dstSchema}
                          onChange={(e) => setDstSchema(e.target.value)}
                        />
                        {dstSchemas.length > 0 && (
                          <button
                            type="button"
                            className="wp-btn wp-btn--secondary wp-btn--sm"
                            onClick={() => setIsCustomTargetSchema(false)}
                          >
                            Choose from list
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            {!destinationConnectionId && (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  {destinations.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`wp-filter-pill ${destType === d ? 'is-active' : ''}`}
                      onClick={() => setDestType(d)}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div className="wp-grid-2">
                  <div>
                    <label className="input-field__label" htmlFor="dst-host">Host URL (optional)</label>
                    <input id="dst-host" className="wp-input" placeholder="https://adb-...azuredatabricks.net" value={dstHost} onChange={(e) => setDstHost(e.target.value)} />
                  </div>
                  <div>
                    <label className="input-field__label" htmlFor="dst-token">Token secret ref</label>
                    <input id="dst-token" className="wp-input wp-mono" placeholder="env:DATABRICKS_TOKEN" value={dstTokenRef} onChange={(e) => setDstTokenRef(e.target.value)} />
                  </div>
                  <div>
                    <label className="input-field__label" htmlFor="dst-cat">
                      {destType === 'snowflake' ? 'Target Database' : 'Target Catalog (optional)'}
                    </label>
                    <input
                      id="dst-cat"
                      className="wp-input"
                      placeholder={destType === 'snowflake' ? 'e.g. DEPAI_TARGET' : 'e.g. dep_dev_databricks'}
                      value={dstCatalog}
                      onChange={(e) => setDstCatalog(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="input-field__label" htmlFor="dst-wh">SQL Warehouse ID (optional)</label>
                    <input id="dst-wh" className="wp-input" value={dstWarehouseId} onChange={(e) => setDstWarehouseId(e.target.value)} />
                  </div>
                </div>
              </>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 16 }}>
              <button
                type="button"
                className="wp-btn wp-btn--primary"
                disabled={testingDstConn}
                onClick={() => handleTestConnectorSide('destination')}
              >
                {testingDstConn ? 'Connecting target...' : 'Test target'}
              </button>
              {dstConnResult && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <StatusPill variant={dstConnResult.ok ? 'success' : 'error'} dot>
                    {dstConnResult.status}
                  </StatusPill>
                  <span
                    style={{
                      fontSize: '0.8rem',
                      color: dstConnResult.ok ? 'var(--color-success)' : 'var(--color-error)',
                    }}
                  >
                    {dstConnResult.message}
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {subStep === 3 && (
        <div className="wp-grid-main-aside">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="wp-card">
              <h2 className="wp-card-title" style={{ marginBottom: 12 }}>Migration mode</h2>
              <div className="wp-grid-2" style={{ marginBottom: 14 }}>
                <button
                  type="button"
                  onClick={() => setMigrationType('full')}
                  style={{
                    textAlign: 'left',
                    padding: 14,
                    borderRadius: 'var(--radius-lg)',
                    border: migrationType === 'full' ? '1.5px solid var(--color-brand-primary)' : '1px solid var(--color-border-light)',
                    background: migrationType === 'full' ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontWeight: 600,
                      fontSize: '0.875rem',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        color: migrationType === 'full' ? 'var(--color-brand-primary)' : 'var(--color-text-muted)',
                      }}
                    >
                      <Icon name="migrations" size={16} />
                    </span>
                    <span>Full migration</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
                    Partitioned bulk extraction + staging + destination bulk load.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMigrationType('incremental')}
                  aria-pressed={migrationType === 'incremental'}
                  style={{
                    textAlign: 'left',
                    padding: 14,
                    borderRadius: 'var(--radius-lg)',
                    border: migrationType === 'incremental' ? '1.5px solid var(--color-brand-primary)' : '1px solid var(--color-border-light)',
                    background: migrationType === 'incremental' ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontWeight: 600,
                      fontSize: '0.875rem',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        color: migrationType === 'incremental' ? 'var(--color-brand-primary)' : 'var(--color-text-muted)',
                      }}
                    >
                      <Icon name="cdc" size={16} />
                    </span>
                    <span>Incremental / CDC</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
                    Watermark / incremental delta synchronization.
                  </div>
                </button>
              </div>


            </section>
          </div>


        </div>
      )}
    </div>
  );
}
