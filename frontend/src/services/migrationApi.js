import axios from 'axios';
import { MIGRATION_API_BASE_URL, MIGRATION_WS_BASE_URL } from '../BaseUrls';
import { getRequestLoadingMessage, loadingTracker } from './loadingTracker';

const migratorHttp = axios.create({
  baseURL: MIGRATION_API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

const stopTracking = (config) => {
  if (config?._loaderTracked) {
    config._loaderTracked = false;
    loadingTracker.stop(config._loaderMessage);
  }
};

migratorHttp.interceptors.request.use(
  (config) => {
    if (!config.skipLoader && !config._loaderTracked) {
      config._loaderTracked = true;
      config._loaderMessage = getRequestLoadingMessage(config);
      loadingTracker.start(config._loaderMessage);
    }
    return config;
  },
  (error) => {
    stopTracking(error?.config);
    return Promise.reject(error);
  },
);

migratorHttp.interceptors.response.use(
  (response) => {
    stopTracking(response.config);
    return response;
  },
  (error) => {
    stopTracking(error?.config);
    return Promise.reject(error);
  },
);

export function formatApiError(error, fallback = 'Request failed') {
  const data = error?.response?.data;
  if (data && typeof data === 'object') {
    if (data.message) {
      return data.error ? `${data.error}: ${data.message}` : data.message;
    }
    if (Array.isArray(data.detail)) {
      return data.detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
    }
    if (typeof data.detail === 'string') {
      return data.detail;
    }
  }
  return error?.message || fallback;
}

export function buildWsUrl(path) {
  if (MIGRATION_WS_BASE_URL) {
    const trimmed = MIGRATION_WS_BASE_URL.replace(/\/+$/, '');
    return `${trimmed}${path}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

export const migrationApi = {
  // 1. System & Knowledge Base
  async getHealth(options = {}) {
    const res = await migratorHttp.get('/health', { skipLoader: options.skipLoader ?? true });
    return res.data;
  },

  async getPathways(options = {}) {
    const res = await migratorHttp.get('/pathways', { skipLoader: options.skipLoader });
    return res.data;
  },

  // 1b. Connectors (saved named connections & backend .env secrets)
  async listConnectors(params = {}, options = {}) {
    const res = await migratorHttp.get('/connectors', {
      params,
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async getEnvSecrets(options = {}) {
    const res = await migratorHttp.get('/connectors/env-secrets', {
      skipLoader: options.skipLoader ?? true,
    });
    return res.data;
  },

  async syncEnvConnectors() {
    const res = await migratorHttp.post('/connectors/sync-env');
    return res.data;
  },

  async createConnector(payload) {
    const res = await migratorHttp.post('/connectors', payload);
    return res.data;
  },

  async updateConnector(connectorId, payload) {
    const res = await migratorHttp.patch(`/connectors/${connectorId}`, payload);
    return res.data;
  },

  async deleteConnector(connectorId) {
    await migratorHttp.delete(`/connectors/${connectorId}`);
  },

  async testConnector(connectorId) {
    const res = await migratorHttp.post(`/connectors/${connectorId}/test`);
    return res.data;
  },

  async testSourceConnector(payload = {}) {
    const res = await migratorHttp.post('/connectors/source/test', payload);
    return res.data;
  },

  async testDestinationConnector(payload = {}) {
    const res = await migratorHttp.post('/connectors/destination/test', payload);
    return res.data;
  },

  async listConnectorDatabases(connectorId, options = {}) {
    const res = await migratorHttp.get(`/connectors/${connectorId}/databases`, {
      skipLoader: options.skipLoader ?? true,
    });
    return res.data;
  },

  async listConnectorSchemas(connectorId, database, options = {}) {
    const res = await migratorHttp.get(`/connectors/${connectorId}/schemas`, {
      params: { database },
      skipLoader: options.skipLoader ?? true,
    });
    return res.data;
  },

  // 2. Migration Configuration & History
  async createMigration(payload) {
    const res = await migratorHttp.post('/migrations', payload);
    return res.data;
  },

  async listMigrations(options = {}) {
    const res = await migratorHttp.get('/migrations', { skipLoader: options.skipLoader });
    return res.data;
  },

  async listMigrationsPage(params = {}, options = {}) {
    const res = await migratorHttp.get('/migrations', {
      params: {
        page: params.page ?? 1,
        page_size: params.pageSize ?? 10,
        ...(params.status && params.status !== 'All' ? { status: params.status } : {}),
        ...(params.pathway && params.pathway !== 'All pathways' ? { pathway: params.pathway } : {}),
        ...(params.search?.trim() ? { search: params.search.trim() } : {}),
      },
      skipLoader: options.skipLoader ?? true,
    });
    return res.data;
  },

  async getMigration(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async updateMigration(migrationId, payload) {
    const res = await migratorHttp.patch(`/migrations/${migrationId}`, payload);
    return res.data;
  },

  async deleteMigration(migrationId) {
    await migratorHttp.delete(`/migrations/${migrationId}`);
  },

  // 3. Discovery, Mappings & Dependency Graph
  async testConnections(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/connections/test`);
    return res.data;
  },

  async testMigrationSourceConnection(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/connections/test/source`);
    return res.data;
  },

  async testMigrationDestinationConnection(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/connections/test/destination`);
    return res.data;
  },

  async triggerDiscovery(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/discovery`);
    return res.data;
  },

  async getDiscovery(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/discovery`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async getCompatibility(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/mappings`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async overrideCanonicalObject(migrationId, objectId, payload) {
    const res = await migratorHttp.patch(
      `/migrations/${migrationId}/mappings/${objectId}`,
      payload,
    );
    return res.data;
  },

  async recommendMappings(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/mappings`);
    return res.data;
  },

  streamRecommendMappings(migrationId, { onMessage } = {}) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(buildWsUrl(`/ws/migrations/${migrationId}/mappings`));
      let settled = false;

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.event === 'mapping_generated') {
            if (onMessage) onMessage(data);
          } else if (data.event === 'completed') {
            settled = true;
            resolve(data);
          } else if (data.event === 'error') {
            settled = true;
            reject(new Error(data.detail || 'Failed to run AutoMapper.'));
          }
        } catch (err) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('WebSocket connection error while running AutoMapper.'));
        }
      };

      ws.onclose = (event) => {
        if (!settled) {
          settled = true;
          reject(new Error(event.reason || 'AutoMapper WebSocket closed unexpectedly.'));
        }
      };
    });
  },

  async getDependencyGraph(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/dependency-graph`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  // 4. Plans, Waves & Approval
  async generatePlan(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/plan`);
    return res.data;
  },

  async getLatestPlan(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/plan`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async approvePlan(migrationId, payload) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/plan/approve`, payload);
    return res.data;
  },

  async listWaves(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/waves`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async approveWave(migrationId, waveNumber, payload) {
    const res = await migratorHttp.post(
      `/migrations/${migrationId}/waves/${waveNumber}/approve`,
      payload,
    );
    return res.data;
  },

  // 6. Execution, Progress, Retries & Logs
  async executeMigration(migrationId, waveNumber = null) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/execute`, null, {
      params: waveNumber !== null ? { wave_number: waveNumber } : undefined,
    });
    return res.data;
  },

  async getMigrationStatus(migrationId) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/status`, {
      skipLoader: true,
    });
    return res.data;
  },

  async listPartitions(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/partitions`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async retryFailedPartitions(migrationId, waveNumber = null) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/retry`, null, {
      params: waveNumber !== null ? { wave_number: waveNumber } : undefined,
    });
    return res.data;
  },

  async cancelMigration(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/cancel`);
    return res.data;
  },

  async getExecutionLogs(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/logs`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

    async triggerCdcSync(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/cdc/sync`);
    return res.data;
  },

  async getCdcStatus(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/cdc/status`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async listQualityRules(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/quality/rules`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async suggestQualityRules(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quality/rules/suggest`);
    return res.data;
  },

  async createQualityRule(migrationId, payload) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quality/rules`, payload);
    return res.data;
  },

  async parseQualityRule(migrationId, payload) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quality/rules/parse`, payload);
    return res.data;
  },

  async deleteQualityRule(migrationId, ruleId) {
    await migratorHttp.delete(`/migrations/${migrationId}/quality/rules/${ruleId}`);
  },

  async listQuarantineRecords(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/quarantine`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async promoteQuarantineRecord(migrationId, recordId, status = 'PROMOTED') {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quarantine/${recordId}/promote`, {
      status,
    });
    return res.data;
  },

  // Data Quality (DQ) Rules
  async listQualityRules(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/quality/rules`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async createQualityRule(migrationId, payload) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quality/rules`, payload);
    return res.data;
  },

  async parseQualityRule(migrationId, payload) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/quality/rules/parse`, payload);
    return res.data;
  },

  async deleteQualityRule(migrationId, ruleId) {
    await migratorHttp.delete(`/migrations/${migrationId}/quality/rules/${ruleId}`);
  },

  // Quarantine Zone
  async listQuarantineRecords(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/quarantine`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async promoteQuarantineRecord(migrationId, recordId, status) {
    const res = await migratorHttp.post(
      `/migrations/${migrationId}/quarantine/${recordId}/promote`,
      { status },
    );
    return res.data;
  },

  async bulkDecideQuarantineRecords(migrationId, status, recordIds = null) {
    const payload = recordIds ? { status, record_ids: recordIds } : { status };
    const res = await migratorHttp.post(
      `/migrations/${migrationId}/quarantine/bulk-decision`,
      payload,
    );
    return res.data;
  },
  
  // 6. Validation & Report
  async triggerValidation(migrationId) {
    const res = await migratorHttp.post(`/migrations/${migrationId}/validation`);
    return res.data;
  },

  async getValidationResults(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/validation`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async getMigrationReport(migrationId, options = {}) {
    const res = await migratorHttp.get(`/migrations/${migrationId}/report`, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  async browseCatalog(payload = {}, options = {}) {
    const res = await migratorHttp.post('/catalog/browse', payload, {
      skipLoader: options.skipLoader,
    });
    return res.data;
  },

  createProgressSocket(migrationId, { onMessage, onError, onClose } = {}) {
    const ws = new WebSocket(buildWsUrl(`/ws/migrations/${migrationId}/progress`));
    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data);
        if (onMessage) onMessage(parsed);
      } catch {
        // ignore malformed message
      }
    };
    ws.onerror = (err) => {
      if (onError) onError(err);
    };
    ws.onclose = (ev) => {
      if (onClose) onClose(ev);
    };
    return ws;
  },
};
