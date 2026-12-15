import { useCallback, useEffect, useMemo, useState } from 'react';
import { AWS_CONFIG_TYPE, CLOUD_LABEL } from '../../BaseUrls';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { formatRelativeTime, formatSystemName } from '../../utils/migrationMapper';

const CONNECTOR_TYPES = [
  { value: 'snowflake', label: 'Snowflake', defaultRole: 'source', supportedNow: true },
  { value: 'databricks', label: 'Databricks', defaultRole: 'destination', supportedNow: true },
  { value: 'sql_server', label: 'SQL Server', defaultRole: 'source', supportedNow: false },
  { value: 'postgresql', label: 'PostgreSQL', defaultRole: 'source', supportedNow: false },
  { value: 'oracle', label: 'Oracle', defaultRole: 'source', supportedNow: false },
];

const DEFAULT_CONFIG_BY_TYPE = {
  snowflake: {
    account: '',
    user: '',
    warehouse: '',
    role: '',
    database: '',
    password: '',
  },
  databricks: {
    host: '',
    catalog: '',
    sql_warehouse_id: '',
    token: '',
  },
  sql_server: {
    host: '',
    port: '1433',
    database: '',
    user: '',
    password: '',
  },
  postgresql: {
    host: '',
    port: '5432',
    database: '',
    user: '',
    password: '',
  },
  oracle: {
    host: '',
    port: '1521',
    database: '',
    user: '',
    password: '',
  },
};

function summarizeEndpoint(conn) {
  const cfg = conn?.config || {};
  if (conn.connector_type === 'snowflake') {
    const parts = [cfg.account, cfg.warehouse, cfg.database].filter(Boolean);
    return parts.join(' · ') || 'No account configured';
  }
  if (conn.connector_type === 'databricks') {
    const parts = [cfg.host, cfg.catalog].filter(Boolean);
    return parts.join(' · ') || 'No host configured';
  }
  const parts = [cfg.host, cfg.port, cfg.database].filter(Boolean);
  return parts.join(' · ') || 'Configured';
}

function formatSecretLabel(conn) {
  const cfg = conn?.config || {};
  const rawRef = cfg.password || cfg.token || '';
  if (rawRef && rawRef !== '***REDACTED***') return rawRef;
  if (conn?.has_secret) return 'Stored (encrypted)';
  return 'Not set';
}

function getConnectorStatusBadge(conn) {
  if (conn.last_status === 'connected') return { label: 'Healthy · connected', variant: 'success' };
  if (conn.last_status === 'failed') return { label: 'Failed', variant: 'error' };
  return { label: 'Not tested', variant: 'neutral' };
}

function ConnectorModal({
  initialConnector,
  envSecrets,
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(initialConnector?.id);
  const { enqueueSnackbar } = useUI();
  const initialType = initialConnector?.connector_type || 'snowflake';
  const [name, setName] = useState(initialConnector?.name || '');
  const [connectorType, setConnectorType] = useState(initialType);
  const [role, setRole] = useState(
    initialConnector?.role ||
      CONNECTOR_TYPES.find((t) => t.value === initialType)?.defaultRole ||
      'source',
  );
  const [cloudTarget, setCloudTarget] = useState(
    initialConnector?.cloud_target || (AWS_CONFIG_TYPE ? 'aws' : 'azure'),
  );
  const [config, setConfig] = useState(() => ({
    ...(DEFAULT_CONFIG_BY_TYPE[initialType] || {}),
    ...(initialConnector?.config || {}),
    ...(initialConnector?.config?.password === '***REDACTED***' ? { password: '' } : {}),
    ...(initialConnector?.config?.token === '***REDACTED***' ? { token: '' } : {}),
  }));
  const [saving, setSaving] = useState(false);

  const envPreset = envSecrets?.connectors?.[connectorType] || null;

  const handleTypeChange = (nextType) => {
    setConnectorType(nextType);
    if (!isEditing) {
      const meta = CONNECTOR_TYPES.find((t) => t.value === nextType);
      if (meta?.defaultRole) setRole(meta.defaultRole);
      setConfig({ ...(DEFAULT_CONFIG_BY_TYPE[nextType] || {}) });
    }
  };

  const handleLoadFromEnv = () => {
    if (!envPreset) return;
    setConfig((prev) => ({
      ...prev,
      ...(DEFAULT_CONFIG_BY_TYPE[connectorType] || {}),
      ...(envPreset.config || {}),
    }));
    if (!name.trim() && envPreset.suggested_name) {
      setName(envPreset.suggested_name);
    }
    if (envPreset.role) setRole(envPreset.role);
    if (envPreset.cloud_target) setCloudTarget(envPreset.cloud_target);
    enqueueSnackbar(`Loaded ${formatSystemName(connectorType)} defaults from backend .env.`, {
      variant: 'info',
    });
  };

  const handleFieldChange = (field, value) => {
    setConfig((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      enqueueSnackbar('Connection name is required.', { variant: 'warning' });
      return;
    }

    setSaving(true);
    try {
      const cleanedConfig = { ...config };
      if (isEditing && initialConnector?.has_secret) {
        if (connectorType === 'snowflake' && !cleanedConfig.password) {
          cleanedConfig.password = '***REDACTED***';
        } else if (connectorType === 'databricks' && !cleanedConfig.token) {
          cleanedConfig.token = '***REDACTED***';
        } else if (!['snowflake', 'databricks'].includes(connectorType) && !cleanedConfig.password) {
          cleanedConfig.password = '***REDACTED***';
        }
      }

      if (isEditing) {
        const updated = await migrationApi.updateConnector(initialConnector.id, {
          name: name.trim(),
          connector_type: connectorType,
          role,
          cloud_target: cloudTarget,
          config: cleanedConfig,
        });
        enqueueSnackbar(`Updated connector "${updated.name}".`, { variant: 'success' });
        onSaved(updated);
      } else {
        const created = await migrationApi.createConnector({
          name: name.trim(),
          connector_type: connectorType,
          role,
          cloud_target: cloudTarget,
          config: cleanedConfig,
          source_origin: 'manual',
        });
        enqueueSnackbar(`Saved connector "${created.name}".`, { variant: 'success' });
        onSaved(created);
      }
      onClose();
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to save connector.'), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={onClose}
    >
      <form
        className="wp-card"
        style={{
          width: 'min(680px, 96vw)',
          maxHeight: '90vh',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          padding: 22,
        }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 className="wp-card-title" style={{ margin: 0 }}>
              {isEditing ? `Edit connector · ${initialConnector.name}` : 'Add connector'}
            </h2>
            <p className="wp-card-subtitle" style={{ marginTop: 4 }}>
              Save named connection credentials to the database for reuse across migrations.
            </p>
          </div>
          <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="wp-grid-2">
          <div>
            <label className="input-field__label" htmlFor="conn-name">Connection name</label>
            <input
              id="conn-name"
              className="wp-input"
              placeholder="e.g. snowflake-prod-01"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="input-field__label" htmlFor="conn-type">Connector type</label>
            <select
              id="conn-type"
              className="wp-select"
              value={connectorType}
              onChange={(e) => handleTypeChange(e.target.value)}
            >
              {CONNECTOR_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}{t.supportedNow ? '' : ' (extensible)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="input-field__label" htmlFor="conn-role">Role</label>
            <select
              id="conn-role"
              className="wp-select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="source">Source</option>
              <option value="destination">Destination</option>
              <option value="both">Source & Destination</option>
            </select>
          </div>
          <div>
            <label className="input-field__label" htmlFor="conn-cloud">Cloud execution plane</label>
            <select
              id="conn-cloud"
              className="wp-select"
              value={cloudTarget}
              onChange={(e) => setCloudTarget(e.target.value)}
            >
              <option value="azure">Azure (ADLS Gen2 / Key Vault)</option>
              <option value="aws">AWS (S3 / Secrets Manager)</option>
            </select>
          </div>
        </div>

        {envPreset && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              background: '#f8fafc',
              border: '1px solid var(--color-border-light)',
              fontSize: '0.8rem',
            }}
          >
            <div>
              <strong>Backend `.env` credentials available</strong>
              <div style={{ color: 'var(--color-text-muted)', marginTop: 2 }}>
                {envPreset.configured
                  ? `Defaults found (${envPreset.secret_configured ? 'secret populated in .env' : 'secret ref only'}).`
                  : 'Environment reference available.'}
              </div>
            </div>
            <button
              type="button"
              className="wp-btn wp-btn--secondary wp-btn--sm"
              onClick={handleLoadFromEnv}
            >
              Fill from .env
            </button>
          </div>
        )}

        {connectorType === 'snowflake' && (
          <div className="wp-grid-2">
            <div>
              <label className="input-field__label" htmlFor="sf-account">Account</label>
              <input
                id="sf-account"
                className="wp-input"
                placeholder="e.g. nwc55683.us-east-1"
                value={config.account || ''}
                onChange={(e) => handleFieldChange('account', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="sf-user">User</label>
              <input
                id="sf-user"
                className="wp-input"
                value={config.user || ''}
                onChange={(e) => handleFieldChange('user', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="sf-wh">Warehouse</label>
              <input
                id="sf-wh"
                className="wp-input"
                value={config.warehouse || ''}
                onChange={(e) => handleFieldChange('warehouse', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="sf-role">Snowflake Role</label>
              <input
                id="sf-role"
                className="wp-input"
                value={config.role || ''}
                onChange={(e) => handleFieldChange('role', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="sf-db">Default Database</label>
              <input
                id="sf-db"
                className="wp-input"
                value={config.database || ''}
                onChange={(e) => handleFieldChange('database', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="sf-pass">Password or Secret Ref</label>
              <input
                id="sf-pass"
                type="text"
                className="wp-input wp-mono"
                placeholder={
                  isEditing && initialConnector?.has_secret
                    ? 'Leave blank to keep stored password'
                    : 'env:SNOWFLAKE_PASSWORD or password'
                }
                value={config.password || ''}
                onChange={(e) => handleFieldChange('password', e.target.value)}
              />
            </div>
          </div>
        )}

        {connectorType === 'databricks' && (
          <div className="wp-grid-2">
            <div>
              <label className="input-field__label" htmlFor="dbx-host">Host URL</label>
              <input
                id="dbx-host"
                className="wp-input"
                placeholder="https://adb-...azuredatabricks.net"
                value={config.host || ''}
                onChange={(e) => handleFieldChange('host', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="dbx-cat">Catalog</label>
              <input
                id="dbx-cat"
                className="wp-input"
                placeholder="e.g. main"
                value={config.catalog || ''}
                onChange={(e) => handleFieldChange('catalog', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="dbx-wh">SQL Warehouse ID</label>
              <input
                id="dbx-wh"
                className="wp-input"
                value={config.sql_warehouse_id || ''}
                onChange={(e) => handleFieldChange('sql_warehouse_id', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="dbx-token">Token or Secret Ref</label>
              <input
                id="dbx-token"
                type="text"
                className="wp-input wp-mono"
                placeholder={
                  isEditing && initialConnector?.has_secret
                    ? 'Leave blank to keep stored token'
                    : 'env:DATABRICKS_TOKEN or token'
                }
                value={config.token || ''}
                onChange={(e) => handleFieldChange('token', e.target.value)}
              />
            </div>
          </div>
        )}

        {!['snowflake', 'databricks'].includes(connectorType) && (
          <div className="wp-grid-2">
            <div>
              <label className="input-field__label" htmlFor="gen-host">Host</label>
              <input
                id="gen-host"
                className="wp-input"
                value={config.host || ''}
                onChange={(e) => handleFieldChange('host', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="gen-port">Port</label>
              <input
                id="gen-port"
                className="wp-input"
                value={config.port || ''}
                onChange={(e) => handleFieldChange('port', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="gen-db">Database</label>
              <input
                id="gen-db"
                className="wp-input"
                value={config.database || ''}
                onChange={(e) => handleFieldChange('database', e.target.value)}
              />
            </div>
            <div>
              <label className="input-field__label" htmlFor="gen-user">User</label>
              <input
                id="gen-user"
                className="wp-input"
                value={config.user || ''}
                onChange={(e) => handleFieldChange('user', e.target.value)}
              />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="input-field__label" htmlFor="gen-pass">Password or Secret Ref</label>
              <input
                id="gen-pass"
                type="text"
                className="wp-input wp-mono"
                placeholder={
                  isEditing && initialConnector?.has_secret
                    ? 'Leave blank to keep stored password'
                    : 'env:DB_PASSWORD or password'
                }
                value={config.password || ''}
                onChange={(e) => handleFieldChange('password', e.target.value)}
              />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
          <button type="button" className="wp-btn wp-btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wp-btn wp-btn--primary" disabled={saving}>
            {saving ? 'Saving...' : isEditing ? 'Save changes' : 'Save connector'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function ConnectorsPage({ connectors: initialConnectors = [], onConnectorsChange }) {
  const [localConnectors, setLocalConnectors] = useState(initialConnectors);
  const connectors = onConnectorsChange ? initialConnectors : localConnectors;
  const updateConnectors = useCallback(
    (updater) => {
      if (onConnectorsChange) {
        onConnectorsChange(updater);
      } else {
        setLocalConnectors(updater);
      }
    },
    [onConnectorsChange],
  );
  const [envSecrets, setEnvSecrets] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [modalConnector, setModalConnector] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [testingId, setTestingId] = useState(null);
  const { enqueueSnackbar } = useUI();

  const loadData = useCallback(async () => {
    try {
      const [listRes, envRes] = await Promise.all([
        migrationApi.listConnectors({}, { skipLoader: true }),
        migrationApi.getEnvSecrets({ skipLoader: true }),
      ]);
      if (Array.isArray(listRes)) {
        updateConnectors(listRes);
      }
      if (envRes) setEnvSecrets(envRes);
    } catch {
      // handled gracefully when backend is offline
    }
  }, [updateConnectors]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadData]);

  const filteredConnectors = useMemo(() => {
    if (typeFilter === 'all') return connectors;
    return connectors.filter((c) => c.connector_type === typeFilter);
  }, [connectors, typeFilter]);

  const handleOpenAdd = () => {
    setModalConnector(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (conn) => {
    setModalConnector(conn);
    setIsModalOpen(true);
  };

  const handleSaved = (savedConn) => {
    updateConnectors((prev) => {
      const exists = prev.some((c) => c.id === savedConn.id);
      return exists
        ? prev.map((c) => (c.id === savedConn.id ? savedConn : c))
        : [...prev, savedConn].sort((a, b) => a.name.localeCompare(b.name));
    });
  };

  const handleTest = async (conn) => {
    setTestingId(conn.id);
    try {
      const res = await migrationApi.testConnector(conn.id);
      if (res?.connector) {
        handleSaved(res.connector);
      }
      if (res?.ok) {
        enqueueSnackbar(res.message || `Connected to ${conn.name}.`, { variant: 'success' });
      } else {
        enqueueSnackbar(res?.message || `Connection test failed for ${conn.name}.`, {
          variant: 'error',
        });
      }
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Connection test failed.'), { variant: 'error' });
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (conn) => {
    try {
      await migrationApi.deleteConnector(conn.id);
      updateConnectors((prev) => prev.filter((c) => c.id !== conn.id));
      enqueueSnackbar(`Deleted connector "${conn.name}".`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to delete connector.'), { variant: 'error' });
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Connectors ({CLOUD_LABEL})</h1>
          <p className="wp-page-subtitle">
            Manage named source and destination credentials stored in the database or pre-filled from backend `.env` secrets.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--primary" onClick={handleOpenAdd}>
            + Add connector
          </button>
        </div>
      </div>

      <div className="wp-filter-pills">
        {[
          { id: 'all', label: `All (${connectors.length})` },
          { id: 'snowflake', label: 'Snowflake' },
          { id: 'databricks', label: 'Databricks' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            className={`wp-filter-pill ${typeFilter === f.id ? 'is-active' : ''}`}
            onClick={() => setTypeFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <section className="wp-card wp-card--flush">
        <div className="wp-table-wrap">
          <table className="wp-table">
            <thead>
              <tr>
                <th>Connection name</th>
                <th>Connector</th>
                <th>Role</th>
                <th>Secret reference</th>
                <th>Status</th>
                <th>Last tested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filteredConnectors.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--color-text-muted)' }}>
                    No connectors saved yet. Click <strong>+ Add connector</strong> to add one.
                  </td>
                </tr>
              ) : (
                filteredConnectors.map((c) => {
                  const statusBadge = getConnectorStatusBadge(c);
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong>{c.name}</strong>
                          {c.source_origin === 'env' && (
                            <StatusPill variant="info">From .env</StatusPill>
                          )}
                        </div>
                        <div className="wp-mono" style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                          {summarizeEndpoint(c)}
                        </div>
                      </td>
                      <td>{formatSystemName(c.connector_type)}</td>
                      <td style={{ textTransform: 'capitalize' }}>{c.role}</td>
                      <td className="wp-mono" style={{ fontSize: '0.76rem' }}>
                        {formatSecretLabel(c)}
                      </td>
                      <td>
                        <StatusPill variant={statusBadge.variant} dot>
                          {statusBadge.label}
                        </StatusPill>
                        {c.last_status === 'failed' && c.last_error && (
                          <div
                            title={c.last_error}
                            style={{
                              fontSize: '0.72rem',
                              color: 'var(--color-danger)',
                              maxWidth: 220,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: 2,
                            }}
                          >
                            {c.last_error}
                          </div>
                        )}
                      </td>
                      <td style={{ color: 'var(--color-text-muted)' }}>
                        {c.last_tested_at ? formatRelativeTime(c.last_tested_at) : 'Never'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="wp-btn wp-btn--secondary wp-btn--sm"
                            disabled={testingId === c.id}
                            onClick={() => handleTest(c)}
                          >
                            {testingId === c.id ? 'Testing...' : 'Test'}
                          </button>
                          <button
                            type="button"
                            className="wp-btn wp-btn--secondary wp-btn--sm"
                            onClick={() => handleOpenEdit(c)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="wp-btn wp-btn--secondary wp-btn--sm"
                            onClick={() => handleDelete(c)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {isModalOpen && (
        <ConnectorModal
          initialConnector={modalConnector}
          envSecrets={envSecrets}
          onClose={() => setIsModalOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
