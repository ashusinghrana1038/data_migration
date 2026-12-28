const listeners = new Set();
let activeRequests = 0;
const activeMessages = new Map();

function currentMessage() {
  return [...activeMessages.keys()].at(-1) || 'Loading data...';
}

function notify() {
  listeners.forEach((listener) => listener(activeRequests, currentMessage()));
}

export function getRequestLoadingMessage(config) {
  const url = (config?.url || '').toLowerCase().split('?')[0];
  const method = (config?.method || 'get').toLowerCase();

  if (url.includes('/health')) return 'Checking platform health...';
  if (url.includes('/connectors/env-secrets')) return 'Loading environment secrets...';
  if (url.includes('/connectors/sync-env')) return 'Syncing .env connectors...';
  if (url.includes('/connectors/source/test') || url.includes('/connections/test/source')) {
    return 'Connecting source connector...';
  }
  if (url.includes('/connectors/destination/test') || url.includes('/connections/test/destination')) {
    return 'Connecting target connector...';
  }
  if (/\/connectors\/[^/]+\/test/.test(url)) return 'Testing connector...';
  if (url.includes('/connectors')) {
    if (method === 'post') return 'Saving connector...';
    if (method === 'patch') return 'Updating connector...';
    if (method === 'delete') return 'Deleting connector...';
    return 'Loading connectors...';
  }
  if (url.includes('/pathways')) return 'Loading connector pathways...';
  if (url.includes('/connections/test')) return 'Testing migration connections...';
  if (url.includes('/discovery')) return 'Running discovery...';
  if (url.includes('/catalog')) return 'Browsing source catalog...';
  if (url.includes('/mappings')) {
    return method === 'get' ? 'Loading table mappings...' : 'Generating table mappings...';
  }
  if (url.includes('/quality/rules')) {
    if (method === 'post') return 'Creating data quality rule...';
    if (method === 'delete') return 'Deleting data quality rule...';
    return 'Loading data quality rules...';
  }
  if (url.includes('/quarantine/bulk-decision')) return 'Updating all quarantine batches...';
  if (url.includes('/quarantine')) {
    return method === 'post' ? 'Updating quarantine batch...' : 'Loading quarantine records...';
  }
  if (url.includes('/plan')) {
    return method === 'get' ? 'Loading migration plan...' : 'Generating migration plan...';
  }
  if (url.includes('/execute')) return 'Starting migration execution...';
  if (url.includes('/validation')) return 'Running migration validation...';
  if (url.includes('/report')) return 'Loading migration report...';
  if (/\/migrations\/?$/.test(url)) {
    if (method === 'post') return 'Creating migration...';
    if (method === 'delete') return 'Deleting migration...';
    return 'Loading migrations...';
  }
  if (url.includes('/oauth2/token') || url.includes('cognito-idp')) return 'Authenticating...';
  if (url.includes('/auth') || url.includes('/login')) return 'Processing sign-in...';
  if (method === 'get') return 'Loading data...';
  if (method === 'delete') return 'Deleting record...';
  return 'Saving changes...';
}

export const loadingTracker = {
  start(message = 'Loading data...') {
    activeRequests += 1;
    const messageCount = activeMessages.get(message) || 0;
    activeMessages.delete(message);
    activeMessages.set(message, messageCount + 1);
    notify();
  },
  stop(message = 'Loading data...') {
    activeRequests = Math.max(0, activeRequests - 1);
    const messageCount = activeMessages.get(message) || 0;
    if (messageCount <= 1) activeMessages.delete(message);
    else activeMessages.set(message, messageCount - 1);
    notify();
  },
  subscribe(listener) {
    listeners.add(listener);
    listener(activeRequests, currentMessage());
    return () => listeners.delete(listener);
  },
};
