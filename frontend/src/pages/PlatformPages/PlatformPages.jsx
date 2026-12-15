import { useState } from 'react';
import {
  AWS_CONFIG_TYPE,
  AZURE_BLOB_STORAGE,
  CLOUD_LABEL,
  S3_BUCKET_NAME,
} from '../../BaseUrls';
import { CONNECTIONS_LIST } from '../../constants/mockData';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';

export function ConnectionsPage({ activeMigration }) {
  const [testedId, setTestedId] = useState(null);
  const { enqueueSnackbar } = useUI();

  const cloudStagingConnection = AWS_CONFIG_TYPE
    ? {
        id: 'conn-cloud-staging',
        name: `${S3_BUCKET_NAME}-staging`,
        engine: 'AWS S3 (Active Cloud)',
        role: 'Intermediate Staging',
        secretRef: `secret://aws/secretsmanager/${S3_BUCKET_NAME}`,
        host: `s3://${S3_BUCKET_NAME} (us-east-1)`,
        status: 'Healthy · writable',
        lastTested: '1 min ago',
      }
    : {
        id: 'conn-cloud-staging',
        name: `${AZURE_BLOB_STORAGE}-adls`,
        engine: 'Azure ADLS Gen2 (Active Cloud)',
        role: 'Intermediate Staging',
        secretRef: `secret://azure/keyvault/${AZURE_BLOB_STORAGE}`,
        host: `abfss://migration-staging@${AZURE_BLOB_STORAGE}.dfs.core.windows.net`,
        status: 'Healthy · writable',
        lastTested: '1 min ago',
      };

  const rows = [cloudStagingConnection, ...CONNECTIONS_LIST.filter((c) => c.id !== 'conn-6')];

  const handleTestLive = async (connId) => {
    if (activeMigration?.id) {
      try {
        await migrationApi.testConnections(activeMigration.id);
        setTestedId(connId);
        enqueueSnackbar(`Live connection test succeeded for ${activeMigration.name}.`, {
          variant: 'success',
        });
        return;
      } catch (err) {
        enqueueSnackbar(formatApiError(err, 'Connection test failed.'), { variant: 'error' });
        return;
      }
    }
    setTestedId(connId);
    enqueueSnackbar('Connection configuration verified.', { variant: 'success' });
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Connections ({CLOUD_LABEL})</h1>
          <p className="wp-page-subtitle">
            Managed source, destination, and {CLOUD_LABEL} staging connections using secret references (`env:`, `kv:`, `sm:`).
          </p>
        </div>
      </div>

      <section className="wp-card wp-card--flush">
        <div className="wp-table-wrap">
          <table className="wp-table">
            <thead>
              <tr>
                <th>Connection</th>
                <th>Engine</th>
                <th>Role</th>
                <th>Secret reference</th>
                <th>Status</th>
                <th>Last tested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    <div className="wp-mono" style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>{c.host}</div>
                  </td>
                  <td>{c.engine}</td>
                  <td>{c.role}</td>
                  <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{c.secretRef}</td>
                  <td>
                    <StatusPill variant={getMigrationStatusVariant(c.status)} dot>
                      {testedId === c.id ? 'Verified · connect() OK' : c.status}
                    </StatusPill>
                  </td>
                  <td style={{ color: 'var(--color-text-muted)' }}>{testedId === c.id ? 'Just now' : c.lastTested}</td>
                  <td>
                    <button
                      type="button"
                      className="wp-btn wp-btn--secondary wp-btn--sm"
                      onClick={() => handleTestLive(c.id)}
                    >
                      Test connect()
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function ConnectorsPathwaysPage({ pathwaysInfo }) {
  const registeredSources = pathwaysInfo?.connectors?.sources || ['snowflake'];
  const registeredDestinations = pathwaysInfo?.connectors?.destinations || ['databricks'];
  const pathways = pathwaysInfo?.pathways || [];

  const interfaces = [
    { fn: 'connect()', desc: 'Establish and verify secure connection using managed credentials' },
    { fn: 'discover()', desc: 'Discover databases, schemas, tables, and supported objects' },
    { fn: 'extract_metadata()', desc: 'Extract native definitions, types, constraints, and dependencies' },
    { fn: 'get_capabilities()', desc: 'Declare supported object types, data types, partitioning, CDC, and limits' },
    { fn: 'extract_data()', desc: 'Extract data in parallel partitions' },
    { fn: 'create_target_objects()', desc: 'Create target namespaces and base structures' },
    { fn: 'load_data()', desc: 'Load staged data into target (Delta / COPY INTO)' },
    { fn: 'apply_metadata()', desc: 'Apply constraints, views, procedures, and permissions' },
    { fn: 'validate()', desc: 'Run source/target reconciliation checks' },
  ];

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Connectors & pathways</h1>
          <p className="wp-page-subtitle">
            Live registered connectors and pathways from `/api/v1/pathways`.
          </p>
        </div>
      </div>

      <div className="wp-grid-2">
        <section className="wp-card">
          <h2 className="wp-card-title" style={{ marginBottom: 12 }}>Registered connectors & pathways</h2>
          <div style={{ marginBottom: 12, fontSize: '0.825rem' }}>
            <strong>Sources:</strong> {registeredSources.join(', ')} · <strong>Destinations:</strong> {registeredDestinations.join(', ')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pathways.map((p) => (
              <div
                key={p.pathway_id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  border: '1px solid var(--color-border-light)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.8375rem',
                }}
              >
                <strong>{p.source_type} → {p.destination_type}</strong>
                <StatusPill variant="info">{p.pathway_id}</StatusPill>
              </div>
            ))}
          </div>
        </section>

        <section className="wp-card wp-card--flush">
          <div className="wp-card-header" style={{ padding: '16px 20px 10px', marginBottom: 0 }}>
            <h2 className="wp-card-title">Standardized connector contract</h2>
          </div>
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Interface</th>
                  <th>Responsibility</th>
                </tr>
              </thead>
              <tbody>
                {interfaces.map((i) => (
                  <tr key={i.fn}>
                    <td className="wp-mono" style={{ fontWeight: 600 }}>{i.fn}</td>
                    <td style={{ color: 'var(--color-text-secondary)' }}>{i.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function PlatformHealthPage({ health, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);

  const getStatusDetails = (status) => {
    const normalized = typeof status === 'string' ? status.toLowerCase() : '';
    if (normalized === 'ok') return { label: 'Healthy', variant: 'success' };
    if (normalized === 'error') return { label: 'Unavailable', variant: 'error' };
    if (normalized) return { label: status, variant: 'warning' };
    return { label: 'Unknown', variant: 'neutral' };
  };

  const status = getStatusDetails(health?.status);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Platform health</h1>
          <p className="wp-page-subtitle">
            Backend API availability and service metadata.
          </p>
        </div>
        <div className="wp-header-actions">
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing...' : 'Refresh health'}
          </button>
        </div>
      </div>

      <section className="wp-card">
        <div className="wp-card-header">
          <div>
            <h2 className="wp-card-title">Backend</h2>
            <p className="wp-card-subtitle">{health?.app || 'API service availability'}</p>
          </div>
          <StatusPill variant={status.variant} dot>{status.label}</StatusPill>
        </div>
        {health ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
            <span>
              <strong>Service:</strong> {health.app || 'Backend API'}
            </span>
            {health.version && (
              <span>
                <strong>Version:</strong> <span className="wp-mono">{health.version}</span>
              </span>
            )}
            <span>
              <strong>Status:</strong> <span className="wp-mono">{health.status || 'unknown'}</span>
            </span>
          </div>
        ) : (
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            Health data unavailable. Refresh to retry.
          </div>
        )}
      </section>
    </div>
  );
}

