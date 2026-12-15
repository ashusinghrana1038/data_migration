/**
 * Supported enterprise migration pathways defined in the platform architecture.
 */
export const SUPPORTED_PATHWAYS = [
  {
    id: 'sql-server-to-snowflake',
    source: 'SQL Server',
    destination: 'Snowflake',
    badge: 'Recommended first',
  },
  {
    id: 'snowflake-to-databricks',
    source: 'Snowflake',
    destination: 'Databricks',
    badge: null,
  },
  {
    id: 'sql-server-to-postgresql',
    source: 'SQL Server',
    destination: 'PostgreSQL',
    badge: null,
  },
  {
    id: 'postgresql-to-snowflake',
    source: 'PostgreSQL',
    destination: 'Snowflake',
    badge: 'CDC ready',
  },
  {
    id: 'oracle-to-snowflake-databricks',
    source: 'Oracle',
    destination: 'Snowflake / Databricks',
    badge: null,
  },
  {
    id: 'databricks-to-snowflake',
    source: 'Databricks',
    destination: 'Snowflake',
    badge: null,
  },
];
