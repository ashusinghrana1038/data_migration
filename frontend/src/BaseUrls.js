const BASEURL = import.meta.env.VITE_API_URI || 'http://localhost:5000/api';

export const MIGRATION_API_BASE_URL =
  import.meta.env.VITE_MIGRATION_API_URL || '/api/v1';
export const MIGRATION_WS_BASE_URL = import.meta.env.VITE_MIGRATION_WS_URL || '';

// export const SDD_BASEURL = import.meta.env.VITE_SDD_BASEURL;
// export const ASK_DEP_API_BASE = import.meta.env.VITE_AGENT_SKILL_API_BASE;
// export const GRAFANA_DASHBOARD_URL = import.meta.env.VITE_GRAFANA_DASHBOARD_URL;
export const S3_BUCKET_NAME = import.meta.env.VITE_S3_BUCKET_NAME || 'migration-data';
export const AZURE_BLOB_STORAGE = import.meta.env.VITE_AZURE_STORAGE_ACCOUNT || 'depazuredev';
export const DATABASE_NAME = import.meta.env.VITE_PG_DATABASE_NAME;
export const AWS_CONFIG_TYPE = import.meta.env.VITE_AWS_CONFIG_TYPE === 'true';
export const PROFILE_ENV = import.meta.env.VITE_PROFILE_ENV || 'dev';
// export const ETL_COPILOT_WEB_SOCKET_URL = import.meta.env.VITE_ETL_COPILOT_WEB_SOCKET_URL;
export const CLIENT_ID = import.meta.env.VITE_CLIENT_ID;
export const TENANT_ID = import.meta.env.VITE_TENANT_ID;
export const REDIRECT_URI = import.meta.env.VITE_REDIRECT_URI || window.location.origin;
export const COGNITO_CLIENT_ID = import.meta.env.VITE_COGNITO_CLIENT_ID;
export const COGNITO_AUTH_URL = import.meta.env.VITE_COGNITO_AUTH_ENDPOINT;
export const COGNITO_DOMAIN = import.meta.env.VITE_COGNITO_DOMAIN;
export const BACKEND_VDE_BASEURL = import.meta.env.VITE_BACKEND_DEV_BASEURL;
// export const DQ_AGENT_WEB_SOCKET_URL = import.meta.env.VITE_DQ_AGENT_WEB_SOCKET_URL;
export const AZURE_AUTHORITY_BASE_URL =
  import.meta.env.VITE_AZURE_AUTHORITY_BASE_URL || 'https://login.microsoftonline.com';

export const CLOUD_PROVIDER = AWS_CONFIG_TYPE ? 'aws' : 'azure';
export const CLOUD_LABEL = AWS_CONFIG_TYPE ? 'AWS' : 'Azure';
export const CLOUD_LLM_ID = AWS_CONFIG_TYPE ? 'llm-2' : 'llm-1';
export const CLOUD_LLM_NAME = AWS_CONFIG_TYPE ? 'Bedrock' : 'ChatGPT';
export const CLOUD_STAGING_URI = AWS_CONFIG_TYPE
  ? `s3://${S3_BUCKET_NAME}`
  : `abfss://migration-staging@${AZURE_BLOB_STORAGE}.dfs.core.windows.net`;

export default BASEURL;
