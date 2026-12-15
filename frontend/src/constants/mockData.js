export const INITIAL_MIGRATIONS = [
  {
    id: 'MIG-001',
    name: 'SQLServer_to_Snowflake',
    source: 'SQL Server',
    destination: 'Snowflake',
    pathway: 'SQL Server → Snowflake',
    type: 'Full',
    status: 'Running · loading',
    lifecycle: 'RUNNING',
    progress: 70,
    tables: 100,
    eta: '1 h 40 m',
    owner: 'Priya Nair',
    updated: '2 min ago',
    sourceConnection: 'sales-sql-prod-01 · SQL Server 2019',
    sourceDb: 'sales_db',
    destConnection: 'wh-analytics · Snowflake',
    destDb: 'analytics_db',
    staging: 's3://migration-data/MIG-001/',
    planVersion: 'v3',
    completedStep: 4,
    activeStep: '5-8',
  },
  {
    id: 'MIG-002',
    name: 'marketing_mart_to_dbx',
    source: 'Snowflake',
    destination: 'Databricks',
    pathway: 'Snowflake → Databricks',
    type: 'Full',
    status: 'Awaiting approval',
    lifecycle: 'PLANNING',
    progress: 0,
    tables: 36,
    eta: '—',
    owner: 'Dana Okafor',
    updated: '1 h ago',
    sourceConnection: 'sf-mkt-prod · Snowflake',
    sourceDb: 'marketing_mart',
    destConnection: 'dbx-unity-prod · Databricks',
    destDb: 'prod_marketing',
    staging: 's3://migration-data/MIG-002/',
    planVersion: 'v1',
    completedStep: 3,
    activeStep: '4',
  },
  {
    id: 'MIG-003',
    name: 'hr_pg_offload',
    source: 'SQL Server',
    destination: 'PostgreSQL',
    pathway: 'SQL Server → PostgreSQL',
    type: 'Full',
    status: 'Completed',
    lifecycle: 'COMPLETED',
    progress: 100,
    tables: 24,
    eta: '—',
    owner: 'Ravi Shah',
    updated: 'Thu 11:20',
    sourceConnection: 'hr-sql-02 · SQL Server 2019',
    sourceDb: 'hr_core',
    destConnection: 'pg-hr-analytics · PostgreSQL 16',
    destDb: 'hr_warehouse',
    staging: 's3://migration-data/MIG-003/',
    planVersion: 'v1',
    completedStep: 11,
    activeStep: '11',
  },
  {
    id: 'MIG-004',
    name: 'billing_pg_to_sf',
    source: 'PostgreSQL',
    destination: 'Snowflake',
    pathway: 'PostgreSQL → Snowflake',
    type: 'Incremental / CDC',
    status: 'Running · CDC',
    lifecycle: 'RUNNING',
    progress: 100,
    tables: 58,
    eta: 'Continuous',
    owner: 'Ravi Shah',
    updated: '4 s ago',
    sourceConnection: 'pg-billing-primary · PostgreSQL 15',
    sourceDb: 'billing_prod',
    destConnection: 'wh-analytics · Snowflake',
    destDb: 'billing_dw',
    staging: 's3://migration-data/MIG-004/',
    planVersion: 'v2',
    completedStep: 8,
    activeStep: 'cdc',
  },
  {
    id: 'MIG-005',
    name: 'erp_oracle_to_sf',
    source: 'Oracle',
    destination: 'Snowflake',
    pathway: 'Oracle → Snowflake',
    type: 'Full',
    status: 'Discovering',
    lifecycle: 'DISCOVERING',
    progress: 38,
    tables: 0,
    eta: '22 min',
    owner: 'Priya Nair',
    updated: '8 min ago',
    sourceConnection: 'ora-erp-prod · Oracle 19c',
    sourceDb: 'ERPPROD',
    destConnection: 'wh-analytics · Snowflake',
    destDb: 'erp_analytics',
    staging: 's3://migration-data/MIG-005/',
    planVersion: '—',
    completedStep: 1,
    activeStep: '2',
  },
  {
    id: 'MIG-006',
    name: 'ml_features_to_sf',
    source: 'Databricks',
    destination: 'Snowflake',
    pathway: 'Databricks → Snowflake',
    type: 'Full',
    status: 'Created',
    lifecycle: 'CREATED',
    progress: 0,
    tables: 0,
    eta: '—',
    owner: 'Dana Okafor',
    updated: 'Mon',
    sourceConnection: 'dbx-unity-prod · Databricks',
    sourceDb: 'feature_store',
    destConnection: 'wh-analytics · Snowflake',
    destDb: 'ml_features_db',
    staging: 's3://migration-data/MIG-006/',
    planVersion: '—',
    completedStep: 0,
    activeStep: '1',
  },
  {
    id: 'MIG-007',
    name: 'gl_archive_to_dbx',
    source: 'Oracle',
    destination: 'Databricks',
    pathway: 'Oracle → Databricks',
    type: 'Full',
    status: 'Failed · validation',
    lifecycle: 'FAILED',
    progress: 100,
    tables: 41,
    eta: '—',
    owner: 'Priya Nair',
    updated: 'Nov 19',
    sourceConnection: 'ora-gl-archive · Oracle 19c',
    sourceDb: 'GL_ARCHIVE',
    destConnection: 'dbx-unity-prod · Databricks',
    destDb: 'finance_gl',
    staging: 's3://migration-data/MIG-007/',
    planVersion: 'v2',
    completedStep: 9,
    activeStep: '10',
  },
  {
    id: 'MIG-008',
    name: 'sales_sandbox',
    source: 'SQL Server',
    destination: 'Snowflake',
    pathway: 'SQL Server → Snowflake',
    type: 'Full',
    status: 'Completed',
    lifecycle: 'COMPLETED',
    progress: 100,
    tables: 12,
    eta: '—',
    owner: 'Ravi Shah',
    updated: 'Nov 14',
    sourceConnection: 'sales-sql-dev · SQL Server 2019',
    sourceDb: 'sales_sandbox',
    destConnection: 'wh-sandbox · Snowflake',
    destDb: 'sales_sbx',
    staging: 's3://migration-data/MIG-008/',
    planVersion: 'v1',
    completedStep: 11,
    activeStep: '11',
  },
];

export const THROUGHPUT_60M = [
  54, 58, 56, 61, 63, 60, 62, 65, 64, 67, 68, 66, 69, 71, 70,
  73, 74, 72, 75, 48, 45, 44, 46, 47, 45, 49, 51, 50,
].map((v, i) => ({
  idx: i,
  value: v,
  throttled: i >= 19 && i <= 24,
}));

export const RECENT_ACTIVITY = [
  {
    id: 'act-1',
    severity: 'error',
    title: 'orders P07 and P11 failed to load (warehouse timeout)',
    meta: 'MIG-001 · 22:14 · system',
  },
  {
    id: 'act-2',
    severity: 'warning',
    title: 'Adaptive throttle: extraction 32 → 24 workers',
    meta: 'MIG-001 · 21:58 · system',
  },
  {
    id: 'act-3',
    severity: 'success',
    title: 'Marcus Lee approved plan v3',
    meta: 'MIG-001 · yesterday 16:40',
  },
  {
    id: 'act-4',
    severity: 'info',
    title: 'Partition plan updated for orders',
    meta: 'MIG-001 · yesterday 15:02',
  },
  {
    id: 'act-5',
    severity: 'success',
    title: 'MIG-003 completed, report generated',
    meta: 'Thu 11:20',
  },
];

export const WORKFLOW_STEPS_OVERVIEW = [
  { step: 1, title: 'Configuration', detail: 'Done', state: 'done', route: 'configure' },
  { step: 2, title: 'Discovery', detail: 'Snapshot taken', state: 'done', route: 'discover' },
  { step: 3, title: 'Analysis', detail: '412 objects', state: 'done', route: 'analyze' },
  { step: 4, title: 'Plan', detail: 'v3 approved', state: 'done', route: 'plan' },
  { step: 5, title: 'Target prep', detail: '100 tables', state: 'done', route: 'execute' },
  { step: 6, title: 'Extraction', detail: '82%', state: 'active', route: 'execute' },
  { step: 7, title: 'Processing', detail: '74%', state: 'active', route: 'execute' },
  { step: 8, title: 'Loading', detail: '70%', state: 'active', route: 'execute' },
  { step: 9, title: 'Metadata', detail: 'Waiting', state: 'pending', route: 'metadata' },
  { step: 10, title: 'Validation', detail: '1 mismatch so far', state: 'warning', route: 'validate' },
  { step: 11, title: 'Completion', detail: 'Not started', state: 'pending', route: 'report' },
];

export const SCOPE_TABLES = [
  { name: 'customers', schema: 'dbo', rows: '100,000,000', size: '0.42 TB', note: 'Large · partitioned', selected: true, excluded: false },
  { name: 'orders', schema: 'dbo', rows: '412,000,000', size: '1.10 TB', note: 'Large · partitioned', selected: true, excluded: false },
  { name: 'order_items', schema: 'dbo', rows: '780,000,000', size: '1.30 TB', note: 'Large · partitioned', selected: true, excluded: false },
  { name: 'payments', schema: 'dbo', rows: '305,000,000', size: '0.52 TB', note: 'Large · partitioned', selected: true, excluded: false },
  { name: 'audit_events', schema: 'dbo', rows: '210,000,000', size: '0.31 TB', note: 'Large · partitioned', selected: true, excluded: false },
  { name: 'addresses', schema: 'dbo', rows: '96,000,000', size: '0.07 TB', note: 'Direct extract', selected: true, excluded: false },
  { name: 'inventory_snapshots', schema: 'dbo', rows: '64,000,000', size: '0.05 TB', note: 'Direct extract', selected: true, excluded: false },
  { name: 'products', schema: 'dbo', rows: '1,200,000', size: '0.8 GB', note: 'Direct extract', selected: true, excluded: false },
  { name: 'tmp_import_2019', schema: 'dbo', rows: '3,400,000', size: '2.1 GB', note: 'Excluded by pattern', selected: false, excluded: true, pattern: 'tmp_*' },
  { name: 'customers_bak', schema: 'dbo', rows: '98,000,000', size: '0.40 TB', note: 'Excluded by pattern', selected: false, excluded: true, pattern: '*_bak' },
];

export const INITIAL_RULES = [
  {
    id: 'mask_email',
    name: 'Mask email',
    kind: 'Masking',
    method: 'Hash local part, keep domain',
    methodShort: 'Hash local part',
    appliesTo: 'customers.email',
    pattern: '*.email, *.email_address',
    columnsCount: 1,
    usedIn: '4 migrations',
    updated: 'Nov 12',
    keepFormat: true,
    active: true,
    previews: [
      { before: 'ana.silva@example.org', after: '7f3a91c2@example.org' },
      { before: 'j.okoye@example.com', after: 'b20e5d18@example.com' },
    ],
  },
  {
    id: 'tokenize_ssn',
    name: 'Tokenize SSN',
    kind: 'Masking',
    method: 'Reversible deterministic token',
    methodShort: 'Reversible token',
    appliesTo: 'customers.ssn, employees.ssn',
    pattern: '*.ssn, *.national_id',
    columnsCount: 2,
    usedIn: '3 migrations',
    updated: 'Nov 12',
    keepFormat: true,
    active: true,
    previews: [
      { before: '123-45-6789', after: 'TOK-994-82-1042' },
      { before: '987-65-4321', after: 'TOK-318-19-5501' },
    ],
  },
  {
    id: 'null_dob',
    name: 'Null out date of birth',
    kind: 'Masking',
    method: 'Replace with NULL',
    methodShort: 'Replace with null',
    appliesTo: 'customers.dob',
    pattern: '*.dob, *.birth_date',
    columnsCount: 1,
    usedIn: '2 migrations',
    updated: 'Oct 30',
    keepFormat: false,
    active: true,
    previews: [
      { before: '1988-04-12', after: 'NULL' },
      { before: '1993-11-29', after: 'NULL' },
    ],
  },
  {
    id: 'redact_card',
    name: 'Redact card number',
    kind: 'Masking',
    method: 'Keep last 4 digits',
    methodShort: 'Keep last 4',
    appliesTo: 'payments.card_pan',
    pattern: '*.card_number, *.card_pan',
    columnsCount: 1,
    usedIn: '1 migrations',
    updated: 'Oct 30',
    keepFormat: true,
    active: true,
    previews: [
      { before: '4111-1111-1111-4242', after: '****-****-****-4242' },
      { before: '5500-0000-0000-8819', after: '****-****-****-8819' },
    ],
  },
  {
    id: 'hash_phone',
    name: 'Hash phone number',
    kind: 'Masking',
    method: 'Salted SHA-256 hash',
    methodShort: 'Salted hash',
    appliesTo: 'addresses.phone',
    pattern: '*.phone, *.mobile',
    columnsCount: 2,
    usedIn: '2 migrations',
    updated: 'Oct 02',
    keepFormat: false,
    active: true,
    previews: [
      { before: '+1-415-555-0192', after: 'sha256:9c82f1b4...' },
      { before: '+44-20-7946-0921', after: 'sha256:4a10d7e8...' },
    ],
  },
  {
    id: 'trim_text',
    name: 'Trim whitespace',
    kind: 'Cleansing',
    method: 'Trim leading and trailing spaces',
    methodShort: 'Trim both ends',
    appliesTo: 'all text columns in dbo.customers',
    pattern: 'dbo.customers.*',
    columnsCount: 11,
    usedIn: '6 migrations',
    updated: 'Sep 18',
    keepFormat: true,
    active: true,
    previews: [
      { before: '  Acme Corp  ', after: 'Acme Corp' },
      { before: '  North Region ', after: 'North Region' },
    ],
  },
  {
    id: 'clamp_timestamps',
    name: 'Default invalid timestamps',
    kind: 'Cleansing',
    method: 'Clamp pre-1900 dates to 1900-01-01',
    methodShort: 'Clamp to 1900-01-01',
    appliesTo: '*.created_at, *.legacy_dt',
    pattern: '*.created_at',
    columnsCount: 4,
    usedIn: '2 migrations',
    updated: 'Nov 20',
    keepFormat: true,
    active: true,
    previews: [
      { before: '1753-01-01 00:00:00', after: '1900-01-01 00:00:00' },
      { before: '2025-08-14 10:22:11', after: '2025-08-14 10:22:11' },
    ],
  },
  {
    id: 'iso_country',
    name: 'Normalize country codes',
    kind: 'Transform',
    method: 'Map to ISO 3166-1 alpha-2',
    methodShort: 'Map to ISO 3166-1',
    appliesTo: 'addresses.country',
    pattern: '*.country, *.country_code',
    columnsCount: 1,
    usedIn: '3 migrations',
    updated: 'Sep 18',
    keepFormat: true,
    active: true,
    previews: [
      { before: 'United States', after: 'US' },
      { before: 'U.K.', after: 'GB' },
    ],
  },
  {
    id: 'cast_money',
    name: 'Cast MONEY to NUMBER(19,4)',
    kind: 'Transform',
    method: 'Exact decimal scale cast',
    methodShort: 'Type cast',
    appliesTo: 'orders.total, payments.amount',
    pattern: 'MONEY columns',
    columnsCount: 18,
    usedIn: '5 migrations',
    updated: 'Aug 29',
    keepFormat: true,
    active: true,
    previews: [
      { before: '$1,240.5000', after: '1240.5000' },
      { before: '$89.9900', after: '89.9900' },
    ],
  },
  {
    id: 'split_name',
    name: 'Split full name',
    kind: 'Transform',
    method: 'Regex split into first & last',
    methodShort: 'Regex split',
    appliesTo: 'customers.full_name',
    pattern: '*.full_name',
    columnsCount: 1,
    usedIn: '1 migrations',
    updated: 'Aug 29',
    keepFormat: true,
    active: true,
    previews: [
      { before: 'Priya Nair', after: 'first: Priya | last: Nair' },
      { before: 'Marcus Lee', after: 'first: Marcus | last: Lee' },
    ],
  },
];

export const DISCOVERY_SNAPSHOT_SUMMARY = [
  { type: 'Tables', found: 102, inScope: 100, notes: '2 excluded by pattern' },
  { type: 'Columns', found: '1,562', inScope: '1,534', notes: 'Types, nullability, defaults' },
  { type: 'Views', found: 38, inScope: 38, notes: '' },
  { type: 'Stored procedures', found: 46, inScope: 46, notes: '16 use dynamic SQL' },
  { type: 'Functions', found: 21, inScope: 21, notes: '' },
  { type: 'Triggers', found: 14, inScope: 14, notes: '' },
  { type: 'Indexes', found: 118, inScope: 118, notes: '' },
  { type: 'Foreign keys', found: 64, inScope: 64, notes: '' },
  { type: 'Sequences', found: 11, inScope: 11, notes: '' },
  { type: 'Grants and ownership', found: 212, inScope: 212, notes: '9 roles' },
];

export const CATALOG_TABLES = [
  {
    name: 'customers',
    rowsShort: '100M',
    rowsFull: '100,000,000',
    size: '0.42 TB',
    clustered: 'clustered on customer_id · 1 partition scheme',
    badges: ['Large · partitioned', '3 likely personal columns'],
    totalCols: 18,
    columns: [
      { idx: 1, name: 'customer_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: 'IDENTITY', keys: 'PK', flag: 'Key', flagVariant: 'neutral' },
      { idx: 2, name: 'external_ref', nativeType: 'UNIQUEIDENTIFIER', nullable: 'No', defaultVal: 'NEWID()', keys: '', flag: '—', flagVariant: null },
      { idx: 3, name: 'full_name', nativeType: 'NVARCHAR(200)', nullable: 'No', defaultVal: '', keys: '', flag: 'Name', flagVariant: 'purple' },
      { idx: 4, name: 'email', nativeType: 'VARCHAR(254)', nullable: 'No', defaultVal: '', keys: 'UQ', flag: 'Email', flagVariant: 'purple' },
      { idx: 5, name: 'ssn', nativeType: 'CHAR(11)', nullable: 'Yes', defaultVal: '', keys: '', flag: 'National ID', flagVariant: 'purple' },
      { idx: 6, name: 'dob', nativeType: 'DATE', nullable: 'Yes', defaultVal: '', keys: '', flag: 'Date of birth', flagVariant: 'purple' },
      { idx: 7, name: 'is_active', nativeType: 'BIT', nullable: 'No', defaultVal: '1', keys: '', flag: '—', flagVariant: null },
      { idx: 8, name: 'credit_limit', nativeType: 'MONEY', nullable: 'Yes', defaultVal: '0', keys: '', flag: '—', flagVariant: null },
      { idx: 9, name: 'region_hid', nativeType: 'HIERARCHYID', nullable: 'Yes', defaultVal: '', keys: '', flag: 'No target type', flagVariant: 'error' },
      { idx: 10, name: 'created_at', nativeType: 'DATETIME', nullable: 'No', defaultVal: 'GETDATE()', keys: '', flag: 'Precision', flagVariant: 'warning' },
      { idx: 11, name: 'updated_at', nativeType: 'DATETIME2(3)', nullable: 'No', defaultVal: 'SYSUTCDATETIME()', keys: '', flag: 'Watermark', flagVariant: 'info' },
      { idx: 12, name: 'tier_code', nativeType: 'VARCHAR(16)', nullable: 'Yes', defaultVal: "'STANDARD'", keys: '', flag: '—', flagVariant: null },
      { idx: 13, name: 'loyalty_pts', nativeType: 'INT', nullable: 'No', defaultVal: '0', keys: '', flag: '—', flagVariant: null },
      { idx: 14, name: 'marketing_opt_in', nativeType: 'BIT', nullable: 'No', defaultVal: '0', keys: '', flag: '—', flagVariant: null },
      { idx: 15, name: 'country_iso', nativeType: 'CHAR(2)', nullable: 'Yes', defaultVal: '', keys: '', flag: '—', flagVariant: null },
      { idx: 16, name: 'segment_id', nativeType: 'INT', nullable: 'Yes', defaultVal: '', keys: 'FK', flag: '—', flagVariant: null },
      { idx: 17, name: 'notes_xml', nativeType: 'XML', nullable: 'Yes', defaultVal: '', keys: '', flag: 'Converted', flagVariant: 'warning' },
      { idx: 18, name: 'row_version', nativeType: 'BINARY(8)', nullable: 'No', defaultVal: '', keys: '', flag: '—', flagVariant: null },
    ],
    constraints: [
      { name: 'PK_customers', desc: 'Primary key · customer_id' },
      { name: 'UX_customers_email', desc: 'Unique · email' },
      { name: 'IX_customers_created', desc: 'Index · created_at' },
      { name: 'FK_orders_customer', desc: 'Referenced by 4 tables' },
    ],
    partitions: [
      { method: 'Primary key range', status: 'Available', variant: 'success' },
      { method: 'Physical partitions', status: 'None', variant: 'neutral' },
      { method: 'Hash split', status: 'Available', variant: 'success' },
    ],
  },
  {
    name: 'orders',
    rowsShort: '412M',
    rowsFull: '412,000,000',
    size: '1.10 TB',
    clustered: 'clustered on order_id · 16 key ranges',
    badges: ['Large · partitioned', 'High write volume'],
    totalCols: 14,
    columns: [
      { idx: 1, name: 'order_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: 'IDENTITY', keys: 'PK', flag: 'Key', flagVariant: 'neutral' },
      { idx: 2, name: 'customer_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: '', keys: 'FK', flag: '—', flagVariant: null },
      { idx: 3, name: 'order_status', nativeType: 'VARCHAR(32)', nullable: 'No', defaultVal: "'NEW'", keys: '', flag: '—', flagVariant: null },
      { idx: 4, name: 'total', nativeType: 'MONEY', nullable: 'No', defaultVal: '0', keys: '', flag: 'Precision', flagVariant: 'warning' },
      { idx: 5, name: 'ordered_at', nativeType: 'DATETIME2(3)', nullable: 'No', defaultVal: 'SYSUTCDATETIME()', keys: '', flag: 'Watermark', flagVariant: 'info' },
    ],
    constraints: [
      { name: 'PK_orders', desc: 'Primary key · order_id' },
      { name: 'FK_orders_customer', desc: 'Foreign key · customers(customer_id)' },
      { name: 'IX_orders_ordered_at', desc: 'Index · ordered_at' },
    ],
    partitions: [
      { method: 'Primary key range', status: 'Available', variant: 'success' },
      { method: 'Physical partitions', status: 'Available', variant: 'success' },
      { method: 'Hash split', status: 'Available', variant: 'success' },
    ],
  },
  {
    name: 'order_items',
    rowsShort: '780M',
    rowsFull: '780,000,000',
    size: '1.30 TB',
    clustered: 'clustered on (order_id, line_no)',
    badges: ['Large · partitioned'],
    totalCols: 10,
    columns: [
      { idx: 1, name: 'order_item_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: 'IDENTITY', keys: 'PK', flag: 'Key', flagVariant: 'neutral' },
      { idx: 2, name: 'order_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: '', keys: 'FK', flag: 'Hash key', flagVariant: 'info' },
      { idx: 3, name: 'product_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: '', keys: 'FK', flag: '—', flagVariant: null },
      { idx: 4, name: 'quantity', nativeType: 'INT', nullable: 'No', defaultVal: '1', keys: '', flag: '—', flagVariant: null },
      { idx: 5, name: 'unit_price', nativeType: 'MONEY', nullable: 'No', defaultVal: '', keys: '', flag: 'Precision', flagVariant: 'warning' },
    ],
    constraints: [
      { name: 'PK_order_items', desc: 'Primary key · order_item_id' },
      { name: 'FK_order_items_order', desc: 'Foreign key · orders(order_id)' },
    ],
    partitions: [
      { method: 'Primary key range', status: 'Available', variant: 'success' },
      { method: 'Physical partitions', status: 'None', variant: 'neutral' },
      { method: 'Hash split', status: 'Recommended', variant: 'info' },
    ],
  },
  {
    name: 'payments',
    rowsShort: '305M',
    rowsFull: '305,000,000',
    size: '0.52 TB',
    clustered: 'clustered on payment_id',
    badges: ['Large · partitioned', '1 likely personal column'],
    totalCols: 12,
    columns: [
      { idx: 1, name: 'payment_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: 'IDENTITY', keys: 'PK', flag: 'Key', flagVariant: 'neutral' },
      { idx: 2, name: 'order_id', nativeType: 'BIGINT', nullable: 'No', defaultVal: '', keys: 'FK', flag: '—', flagVariant: null },
      { idx: 3, name: 'amount', nativeType: 'MONEY', nullable: 'No', defaultVal: '', keys: '', flag: 'Precision', flagVariant: 'warning' },
      { idx: 4, name: 'card_last4', nativeType: 'CHAR(4)', nullable: 'Yes', defaultVal: '', keys: '', flag: 'PCI', flagVariant: 'purple' },
    ],
    constraints: [{ name: 'PK_payments', desc: 'Primary key · payment_id' }],
    partitions: [
      { method: 'Primary key range', status: 'Available', variant: 'success' },
      { method: 'Physical partitions', status: 'None', variant: 'neutral' },
      { method: 'Hash split', status: 'Available', variant: 'success' },
    ],
  },
  { name: 'audit_events', rowsShort: '210M', rowsFull: '210,000,000', size: '0.31 TB', clustered: 'partitioned monthly by event_ts', badges: ['Large · partitioned'], totalCols: 9, columns: [], constraints: [], partitions: [] },
  { name: 'addresses', rowsShort: '96M', rowsFull: '96,000,000', size: '0.07 TB', clustered: 'clustered on address_id', badges: ['Direct extract', '1 likely personal column'], totalCols: 11, columns: [], constraints: [], partitions: [] },
  { name: 'inventory_snapshots', rowsShort: '64M', rowsFull: '64,000,000', size: '0.05 TB', clustered: 'clustered on snapshot_id', badges: ['Direct extract'], totalCols: 8, columns: [], constraints: [], partitions: [] },
  { name: 'products', rowsShort: '1.2M', rowsFull: '1,200,000', size: '0.8 GB', clustered: 'clustered on product_id', badges: ['Direct extract'], totalCols: 15, columns: [], constraints: [], partitions: [] },
];

export const COMPAT_BY_OBJECT_TYPE = [
  { type: 'Tables', total: 100, exact: 84, converted: 16, unsupported: 0 },
  { type: 'Views', total: 38, exact: 22, converted: 12, unsupported: 4 },
  { type: 'Stored procedures', total: 46, exact: 8, converted: 22, unsupported: 16 },
  { type: 'Functions', total: 21, exact: 9, converted: 9, unsupported: 3 },
  { type: 'Triggers', total: 14, exact: 0, converted: 2, unsupported: 12 },
  { type: 'Indexes', total: 118, exact: 40, converted: 78, unsupported: 0 },
  { type: 'Foreign keys', total: 64, exact: 52, converted: 12, unsupported: 0 },
  { type: 'Sequences', total: 11, exact: 11, converted: 0, unsupported: 0 },
];

export const UNSUPPORTED_DECISIONS = [
  {
    id: 'usp_close_period',
    object: 'dbo.usp_close_period',
    category: 'Procedures',
    type: 'Procedure',
    subtitle: 'Stored procedure · used by 2 jobs · depends on payments, customers',
    reason: 'Cursor loop with temp tables',
    draftLabel: 'Draft ready',
    draftVariant: 'warning',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL',
    targetLang: 'DRAFT · SNOWFLAKE SCRIPTING',
    sourceCode: `CREATE PROCEDURE dbo.usp_close_period
  @period_id INT
AS BEGIN
  DECLARE @cust BIGINT, @bal MONEY;
  DECLARE c CURSOR FOR
    SELECT customer_id, SUM(amount)
    FROM dbo.payments
    WHERE period_id = @period_id
    GROUP BY customer_id;
  OPEN c;
  FETCH NEXT FROM c INTO @cust, @bal;
  WHILE @@FETCH_STATUS = 0 BEGIN
    UPDATE dbo.customers
      SET balance = balance - @bal
      WHERE customer_id = @cust;
    FETCH NEXT FROM c INTO @cust, @bal;
  END
  CLOSE c; DEALLOCATE c;
END`,
    draftCode: `CREATE OR REPLACE PROCEDURE analytics_db.dbo.usp_close_period(
  period_id NUMBER)
RETURNS STRING
LANGUAGE SQL
AS
BEGIN
  MERGE INTO analytics_db.dbo.customers c
  USING (
    SELECT customer_id, SUM(amount) AS bal
    FROM analytics_db.dbo.payments
    WHERE period_id = :period_id
    GROUP BY customer_id
  ) p ON c.customer_id = p.customer_id
  WHEN MATCHED THEN UPDATE
    SET c.balance = c.balance - p.bal;
  RETURN 'ok';
END;`,
    notes: [
      { title: 'Cursor loop to MERGE.', text: 'Row-by-row updates become one set-based statement. Same result, far faster on 305 M payments.' },
      { title: 'MONEY to NUMBER.', text: 'The mapped type is NUMBER(19,4), so the arithmetic is unchanged.' },
      { title: 'Check before accepting.', text: 'The source loop has no ORDER BY, so row order did not matter. If a hidden dependency exists, the result could differ.' },
    ],
  },
  {
    id: 'usp_rebuild_stats',
    object: 'dbo.usp_rebuild_stats',
    category: 'Procedures',
    type: 'Procedure',
    subtitle: 'Stored procedure · admin maintenance job',
    reason: 'Uses dynamic SQL and system views',
    draftLabel: 'Needs a person',
    draftVariant: 'error',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL',
    targetLang: 'DRAFT · SNOWFLAKE SCRIPTING',
    sourceCode: `CREATE PROCEDURE dbo.usp_rebuild_stats @schema SYSNAME
AS BEGIN
  DECLARE @sql NVARCHAR(MAX) = '';
  SELECT @sql += 'UPDATE STATISTICS ' + QUOTENAME(@schema) + '.' + QUOTENAME(name) + ';'
  FROM sys.tables WHERE schema_id = SCHEMA_ID(@schema);
  EXEC sp_executesql @sql;
END`,
    draftCode: `-- Snowflake manages table micro-partition statistics automatically.
-- Recommended action: Exclude from migration or replace with metadata check.`,
    notes: [
      { title: 'Engine-specific maintenance.', text: 'Snowflake does not expose UPDATE STATISTICS; query clustering and statistics are automatic.' },
      { title: 'Dynamic SQL ambiguity.', text: 'Flagged for human decision because sp_executesql targets SQL Server sys.tables.' },
    ],
  },
  {
    id: 'trg_orders_audit',
    object: 'dbo.trg_orders_audit',
    category: 'Triggers',
    type: 'Trigger',
    subtitle: 'Trigger on dbo.orders · AFTER INSERT, UPDATE',
    reason: 'Targets have no triggers',
    draftLabel: 'Stream + task',
    draftVariant: 'warning',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL TRIGGER',
    targetLang: 'DRAFT · SNOWFLAKE STREAM + TASK',
    sourceCode: `CREATE TRIGGER dbo.trg_orders_audit
ON dbo.orders AFTER INSERT, UPDATE AS
BEGIN
  INSERT INTO dbo.audit_events(entity, entity_id, changed_at)
  SELECT 'orders', order_id, SYSUTCDATETIME() FROM inserted;
END`,
    draftCode: `CREATE OR REPLACE STREAM analytics_db.dbo.orders_audit_stream
  ON TABLE analytics_db.dbo.orders;

CREATE OR REPLACE TASK analytics_db.dbo.task_orders_audit
  WAREHOUSE = wh_analytics
  SCHEDULE = '1 MINUTE'
  WHEN SYSTEM$STREAM_HAS_DATA('analytics_db.dbo.orders_audit_stream')
AS
  INSERT INTO analytics_db.dbo.audit_events(entity, entity_id, changed_at)
  SELECT 'orders', order_id, CURRENT_TIMESTAMP()
  FROM analytics_db.dbo.orders_audit_stream
  WHERE METADATA$ACTION = 'INSERT';`,
    notes: [
      { title: 'Trigger to Stream + Task.', text: 'Snowflake does not support DML triggers; a Stream + scheduled Task captures inserts and updates.' },
      { title: 'Latency difference.', text: 'Tasks run asynchronously (1 min schedule) rather than synchronously inside the transaction.' },
    ],
  },
  {
    id: 'trg_payments_audit',
    object: 'dbo.trg_payments_audit',
    category: 'Triggers',
    type: 'Trigger',
    subtitle: 'Trigger on dbo.payments · AFTER INSERT',
    reason: 'Targets have no triggers',
    draftLabel: 'Stream + task',
    draftVariant: 'warning',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL TRIGGER',
    targetLang: 'DRAFT · SNOWFLAKE STREAM + TASK',
    sourceCode: `CREATE TRIGGER dbo.trg_payments_audit ON dbo.payments AFTER INSERT AS
INSERT INTO dbo.audit_events(entity, entity_id, changed_at)
SELECT 'payments', payment_id, SYSUTCDATETIME() FROM inserted;`,
    draftCode: `CREATE OR REPLACE STREAM analytics_db.dbo.payments_audit_stream ON TABLE analytics_db.dbo.payments;`,
    notes: [
      { title: 'Stream + Task pattern.', text: 'Matches the audit pattern used on dbo.orders.' },
    ],
  },
  {
    id: 'fn_region_path',
    object: 'dbo.fn_region_path',
    category: 'Other',
    type: 'Function',
    subtitle: 'Scalar function · uses HIERARCHYID methods',
    reason: 'Uses HIERARCHYID methods',
    draftLabel: 'Needs a person',
    draftVariant: 'error',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL FUNCTION',
    targetLang: 'DRAFT · MANUAL REWRITE NEEDED',
    sourceCode: `CREATE FUNCTION dbo.fn_region_path(@h HIERARCHYID)
RETURNS VARCHAR(200) AS
BEGIN
  RETURN @h.ToString();
END`,
    draftCode: `-- HIERARCHYID has no native Snowflake equivalent.
-- Consider storing materialized path VARCHAR(200) during PySpark Stage 7.`,
    notes: [
      { title: 'Unsupported CLR type.', text: 'HIERARCHYID requires converting to a materialized path string or parent_id self-join.' },
    ],
  },
  {
    id: 'vw_customer_tree',
    object: 'dbo.vw_customer_tree',
    category: 'Other',
    type: 'View',
    subtitle: 'View · recursive hierarchy query',
    reason: 'Recursive hierarchy query',
    draftLabel: 'Draft ready',
    draftVariant: 'warning',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL VIEW',
    targetLang: 'DRAFT · SNOWFLAKE RECURSIVE CTE VIEW',
    sourceCode: `CREATE VIEW dbo.vw_customer_tree AS
WITH Tree AS (
  SELECT customer_id, parent_id, 0 AS depth FROM dbo.customers WHERE parent_id IS NULL
  UNION ALL
  SELECT c.customer_id, c.parent_id, t.depth + 1 FROM dbo.customers c JOIN Tree t ON c.parent_id = t.customer_id
)
SELECT * FROM Tree;`,
    draftCode: `CREATE OR REPLACE VIEW analytics_db.dbo.vw_customer_tree AS
WITH RECURSIVE Tree AS (
  SELECT customer_id, parent_id, 0 AS depth FROM analytics_db.dbo.customers WHERE parent_id IS NULL
  UNION ALL
  SELECT c.customer_id, c.parent_id, t.depth + 1 FROM analytics_db.dbo.customers c JOIN Tree t ON c.parent_id = t.customer_id
)
SELECT * FROM Tree;`,
    notes: [
      { title: 'Added RECURSIVE keyword.', text: 'Snowflake requires WITH RECURSIVE for recursive CTEs.' },
    ],
  },
  {
    id: 'vw_open_cursor_report',
    object: 'dbo.vw_open_cursor_report',
    category: 'Other',
    type: 'View',
    subtitle: 'View · references SQL_VARIANT column',
    reason: 'Uses SQL_VARIANT column',
    draftLabel: 'Needs a person',
    draftVariant: 'error',
    decision: 'Undecided',
    sourceLang: 'SOURCE · T-SQL VIEW',
    targetLang: 'DRAFT · MANUAL REVIEW NEEDED',
    sourceCode: `CREATE VIEW dbo.vw_open_cursor_report AS
SELECT event_id, payload_variant FROM dbo.legacy_events;`,
    draftCode: `-- SQL_VARIANT should be mapped to VARIANT or VARCHAR in Type Mappings before creating this view.`,
    notes: [
      { title: 'SQL_VARIANT dependency.', text: 'Resolve SQL_VARIANT column mapping or exclude this legacy reporting view.' },
    ],
  },
];

export const TYPE_MAPPINGS = [
  { id: 'varchar', source: 'VARCHAR(n)', canonical: 'STRING(n)', target: 'VARCHAR(n)', columns: 612, tables: 94, outcome: 'Exact', rawDetail: 'VARCHAR(n) · ASCII / UTF-8 collation', canonicalDetail: 'STRING(n) · variable-length text', targetDetail: 'VARCHAR(n)', note: 'Exact semantic match. Maximum Snowflake VARCHAR length is 16 MB.', options: ['VARCHAR(n) (default)', 'TEXT'] },
  { id: 'nvarchar', source: 'NVARCHAR(n)', canonical: 'STRING(n)', target: 'VARCHAR(n)', columns: 204, tables: 68, outcome: 'Exact', rawDetail: 'NVARCHAR(n) · UTF-16 Unicode', canonicalDetail: 'STRING(n) · UTF-8 normalized', targetDetail: 'VARCHAR(n)', note: 'Snowflake VARCHAR stores UTF-8 natively with character semantics.', options: ['VARCHAR(n) (default)', 'TEXT'] },
  { id: 'decimal', source: 'DECIMAL(p,s)', canonical: 'DECIMAL(p,s)', target: 'NUMBER(p,s)', columns: 133, tables: 42, outcome: 'Exact', rawDetail: 'DECIMAL(p,s) · precision 1–38', canonicalDetail: 'DECIMAL(p,s) · fixed-point numeric', targetDetail: 'NUMBER(p,s)', note: 'Precision and scale preserved identically.', options: ['NUMBER(p,s) (default)'] },
  { id: 'int', source: 'INT', canonical: 'INT32', target: 'NUMBER(10,0)', columns: 188, tables: 76, outcome: 'Converted', rawDetail: 'INT · signed 32-bit integer', canonicalDetail: 'INT32 · 4-byte integer', targetDetail: 'NUMBER(10,0)', note: 'Snowflake stores integers as fixed-point NUMBER(38,0) or NUMBER(10,0).', options: ['NUMBER(10,0) (default)', 'NUMBER(38,0)', 'INTEGER'] },
  { id: 'bigint', source: 'BIGINT', canonical: 'INT64', target: 'NUMBER(38,0)', columns: 96, tables: 49, outcome: 'Converted', rawDetail: 'BIGINT · signed 64-bit integer', canonicalDetail: 'INT64 · 8-byte integer', targetDetail: 'NUMBER(38,0)', note: 'Preserves full 64-bit integer range without overflow.', options: ['NUMBER(38,0) (default)', 'NUMBER(19,0)'] },
  { id: 'datetime', source: 'DATETIME / DATETIME2', canonical: 'TIMESTAMP(n)', target: 'TIMESTAMP_NTZ', columns: 173, tables: 24, outcome: 'Converted', rawDetail: 'DATETIME · 3.33 ms resolution · 1753–9999', canonicalDetail: 'TIMESTAMP(3) · no time zone', targetDetail: 'TIMESTAMP_NTZ(9)', note: 'Loss-aware note. DATETIME rounds to .000, .003 or .007 seconds. The target keeps those exact values, so checksums must normalize fractional seconds.', options: ['TIMESTAMP_NTZ(9) (default)', 'TIMESTAMP_NTZ(3)', 'TIMESTAMP_LTZ(9)'] },
  { id: 'bit', source: 'BIT', canonical: 'BOOL', target: 'BOOLEAN', columns: 61, tables: 38, outcome: 'Converted', rawDetail: 'BIT · 0 / 1 / NULL', canonicalDetail: 'BOOL · boolean', targetDetail: 'BOOLEAN', note: '0 maps to FALSE, 1 maps to TRUE during PySpark Stage 7.', options: ['BOOLEAN (default)', 'NUMBER(1,0)'] },
  { id: 'guid', source: 'UNIQUEIDENTIFIER', canonical: 'STRING(36)', target: 'VARCHAR(36)', columns: 22, tables: 19, outcome: 'Converted', rawDetail: 'UNIQUEIDENTIFIER · 16-byte UUID', canonicalDetail: 'STRING(36) · canonical UUID string', targetDetail: 'VARCHAR(36)', note: 'Formatted as lowercase RFC 4122 hyphenated UUID.', options: ['VARCHAR(36) (default)', 'BINARY(16)'] },
  { id: 'money', source: 'MONEY', canonical: 'DECIMAL(19,4)', target: 'NUMBER(19,4)', columns: 18, tables: 9, outcome: 'Converted', rawDetail: 'MONEY · 8-byte currency', canonicalDetail: 'DECIMAL(19,4)', targetDetail: 'NUMBER(19,4)', note: 'Exact 4-decimal currency scale preserved.', options: ['NUMBER(19,4) (default)', 'NUMBER(38,4)'] },
  { id: 'xml', source: 'XML', canonical: 'DOCUMENT', target: 'VARIANT', columns: 6, tables: 4, outcome: 'Converted', rawDetail: 'XML · structured markup', canonicalDetail: 'DOCUMENT · semi-structured', targetDetail: 'VARIANT', note: 'Parsed via PARSE_XML() into Snowflake VARIANT.', options: ['VARIANT (default)', 'VARCHAR(16777216)'] },
  { id: 'varbinary', source: 'VARBINARY(MAX)', canonical: 'BINARY', target: 'BINARY (8 MB limit)', columns: 12, tables: 5, outcome: 'Converted · 3 exceed limit', rawDetail: 'VARBINARY(MAX) · up to 2 GB', canonicalDetail: 'BINARY · byte array', targetDetail: 'BINARY (8 MB max)', note: '3 source columns contain values exceeding Snowflake 8 MB BINARY limit. External stage pointer recommended.', options: ['BINARY (8 MB limit) (default)', 'VARCHAR (Base64)', 'Exclude oversized'] },
  { id: 'geography', source: 'GEOGRAPHY', canonical: 'GEO', target: 'GEOGRAPHY', columns: 4, tables: 2, outcome: 'Converted', rawDetail: 'GEOGRAPHY · WKB / WGS84', canonicalDetail: 'GEO · geospatial', targetDetail: 'GEOGRAPHY', note: 'Exported as WKT/GeoJSON and loaded into Snowflake GEOGRAPHY.', options: ['GEOGRAPHY (default)', 'VARIANT (GeoJSON)'] },
  { id: 'hierarchyid', source: 'HIERARCHYID', canonical: '—', target: 'No target type', columns: 3, tables: 2, outcome: 'Unsupported', rawDetail: 'HIERARCHYID · SQL Server CLR type', canonicalDetail: 'UNSUPPORTED', targetDetail: 'No native target type', note: 'Convert to materialized path VARCHAR(255) in Stage 7 or exclude columns.', options: ['No target type (default)', 'VARCHAR(255) materialized path', 'Exclude column'] },
  { id: 'sql_variant', source: 'SQL_VARIANT', canonical: '—', target: 'No target type', columns: 2, tables: 1, outcome: 'Unsupported', rawDetail: 'SQL_VARIANT · heterogeneous scalar', canonicalDetail: 'UNSUPPORTED', targetDetail: 'No native target type', note: 'Convert to VARIANT (JSON-wrapped) or VARCHAR.', options: ['No target type (default)', 'VARIANT', 'VARCHAR'] },
];

export const DEPENDENCY_LEVELS = [
  { level: 'Level 0', title: 'Reference tables · 31', color: 'tables', items: ['products', 'countries', 'currencies', 'warehouses'], more: '+ 27 more tables' },
  { level: 'Level 1', title: 'Parent tables · 38', color: 'tables', items: ['customers', 'addresses', 'employees', 'suppliers'], more: '+ 34 more tables' },
  { level: 'Level 2', title: 'Child tables · 22', color: 'tables', items: ['orders', 'inventory_snapshots', 'returns', 'shipments'], more: '+ 18 more tables' },
  { level: 'Level 3', title: 'Grandchild tables · 9', color: 'tables', items: ['order_items', 'payments', 'audit_events', 'refunds'], more: '+ 5 more tables' },
  { level: 'Level 4', title: 'Views · 38', color: 'views', items: ['vw_customer_tree', 'vw_order_summary', 'vw_open_balance', 'vw_sales_daily'], more: '+ 34 more views' },
  { level: 'Level 5', title: 'Routines · 81', color: 'routines', items: ['usp_close_period', 'fn_region_path', 'trg_orders_audit', 'seq_invoice'], more: '+ 77 more objects' },
  { level: 'Level 6', title: 'Grants · 212', color: 'grants', items: ['role analytics_ro', 'role etl_rw', 'role finance_ro', 'owner dbo'], more: '+ 208 more grants' },
];

export const PARTITION_STRATEGY_ROWS = [
  { table: 'customers', rows: '100 M', strategy: 'Primary key range', partitions: 4, rowsEach: '25 M', concurrency: 4 },
  { table: 'orders', rows: '412 M', strategy: 'Primary key range', partitions: 16, rowsEach: '25.8 M', concurrency: 8 },
  { table: 'order_items', rows: '780 M', strategy: 'Hash split on order_id', partitions: 32, rowsEach: '24.4 M', concurrency: 8 },
  { table: 'payments', rows: '305 M', strategy: 'Primary key range', partitions: 12, rowsEach: '25.4 M', concurrency: 6 },
  { table: 'audit_events', rows: '210 M', strategy: 'Physical partitions', partitions: 8, rowsEach: '26.3 M', concurrency: 6 },
  { table: 'Other 95 tables', rows: '113 M', strategy: 'Direct extract or small chunks', partitions: 114, rowsEach: 'varies', concurrency: 12 },
];

export const PLAN_EXECUTION_STEPS = [
  { step: 1, action: 'create_schema', source: '—', target: 'ANALYTICS_DB.DBO', runsAfter: '—' },
  { step: 2, action: 'create_table', source: 'dbo.customers', target: 'ANALYTICS_DB.CUSTOMERS', runsAfter: 'Step 1' },
  { step: 3, action: 'extract_data', source: 'dbo.customers', target: 's3://migration-data/MIG-001/customers/', runsAfter: 'Step 2' },
  { step: 4, action: 'load_data', source: 'staged partitions 1–4', target: 'ANALYTICS_DB.CUSTOMERS', runsAfter: 'Step 3' },
  { step: 5, action: 'validate_data', source: 'dbo.customers', target: 'ANALYTICS_DB.CUSTOMERS', runsAfter: 'Step 4' },
  { step: 6, action: 'create_table', source: 'dbo.orders', target: 'ANALYTICS_DB.ORDERS', runsAfter: 'Step 1' },
  { step: 7, action: 'extract_data', source: 'dbo.orders', target: 's3://migration-data/MIG-001/orders/', runsAfter: 'Step 6' },
  { step: 8, action: 'load_data', source: 'staged partitions 1–16', target: 'ANALYTICS_DB.ORDERS', runsAfter: 'Step 7' },
  { step: 9, action: 'validate_data', source: 'dbo.orders', target: 'ANALYTICS_DB.ORDERS', runsAfter: 'Step 8' },
  { step: 10, action: 'create_table', source: 'dbo.order_items', target: 'ANALYTICS_DB.ORDER_ITEMS', runsAfter: 'Step 6' },
  { step: 11, action: 'extract_data', source: 'dbo.order_items', target: 's3://migration-data/MIG-001/order_items/', runsAfter: 'Step 10' },
  { step: 12, action: 'apply_metadata', source: 'PKs, FKs, Views, Grants', target: 'ANALYTICS_DB.DBO', runsAfter: 'Step 530' },
];

export const INITIAL_APPROVALS = [
  {
    id: 'apr-1',
    kind: 'Plan approval',
    kindVariant: 'info',
    age: '1 h ago',
    title: 'Approve plan v1 for marketing_mart_to_dbx',
    detailTitle: 'Approve plan v1 · MIG-002',
    subtitle: 'marketing_mart_to_dbx · Snowflake → Databricks · requested by Dana Okafor',
    migrationId: 'MIG-002',
    status: 'Pending',
    scope: '36 tables, 1 schema marketing',
    target: 'Databricks catalog prod_marketing, Delta tables',
    compatibility: '140 objects: 112 exact, 24 converted, 4 unsupported (excluded)',
    estimated: '2 h 05 m · 410 GB staged · 38 partitions',
    loading: 'Parquet to Delta tables via COPY INTO',
    warning: 'Writes to a production target. After approval the plan is immutable. Target preparation runs deterministically from it.',
  },
  {
    id: 'apr-2',
    kind: 'Exclusion',
    kindVariant: 'warning',
    age: '1 h ago',
    title: 'Exclude 4 unsupported views',
    detailTitle: 'Exclude 4 unsupported views · MIG-002',
    subtitle: 'MIG-002 · requested by Dana Okafor',
    migrationId: 'MIG-002',
    status: 'Pending',
    scope: '4 legacy views referencing Snowflake lateral flatten syntax',
    target: 'Recorded in final report as explicitly excluded',
    compatibility: '4 unsupported objects flagged for manual rewrite post-cutover',
    estimated: 'Zero data impact · metadata only',
    loading: 'Excluded objects are skipped deterministically in Step 9',
    warning: 'Excluded views will not be created in Databricks prod_marketing and will be listed in the Step 11 migration report.',
  },
  {
    id: 'apr-3',
    kind: 'Cutover',
    kindVariant: 'purple',
    age: '12 min ago',
    title: 'Controlled cutover to Snowflake',
    detailTitle: 'Controlled cutover · MIG-004',
    subtitle: 'MIG-004 · lag 4.2 s · requested by Ravi Shah',
    migrationId: 'MIG-004',
    status: 'Pending',
    scope: '58 tables in billing_prod · PostgreSQL → Snowflake CDC',
    target: 'Snowflake database billing_dw (production readers)',
    compatibility: 'All 58 tables validated · row counts & checksums matched',
    estimated: 'Cutover window < 45 s · current replication lag 4.2 s',
    loading: 'Transaction-log CDC replay (LSN 0/48A29C10)',
    warning: 'Cutover pauses new writes briefly, drains remaining CDC events, runs final validation checks, and promotes Snowflake target.',
  },
];

export const INITIAL_RECENT_DECISIONS = [
  { request: 'Plan v3 · MIG-001', decision: 'Approved', by: 'Marcus Lee', when: 'Yesterday 16:40' },
  { request: 'Exclude 12 objects · MIG-001', decision: 'Approved', by: 'Marcus Lee', when: 'Yesterday 16:31' },
  { request: 'Plan v2 · MIG-001', decision: 'Changes requested', by: 'Marcus Lee', when: 'Nov 23' },
  { request: 'Plan v1 · MIG-003', decision: 'Approved', by: 'Marcus Lee', when: 'Nov 18' },
];

export const EXECUTION_TABLES = [
  { table: 'customers', stage: 'Loaded', partitions: '4 / 4', rowsLoaded: '100 M', progress: 100, status: 'Loaded', category: 'Completed' },
  { table: 'orders', stage: 'Loading', partitions: '14 / 16', rowsLoaded: '350 M', progress: 88, status: '2 failed', category: 'Failed' },
  { table: 'order_items', stage: 'Loading', partitions: '24 / 32', rowsLoaded: '578 M', progress: 75, status: 'Running', category: 'In progress' },
  { table: 'payments', stage: 'Extracting', partitions: '8 / 12', rowsLoaded: '183 M', progress: 67, status: '2 failed', category: 'Failed' },
  { table: 'audit_events', stage: 'Staging', partitions: '5 / 8', rowsLoaded: '118 M', progress: 63, status: '1 failed', category: 'Failed' },
  { table: 'inventory_snapshots', stage: 'Staging', partitions: '0 / 1', rowsLoaded: '0', progress: 15, status: '1 failed', category: 'Failed' },
  { table: 'addresses', stage: 'Loaded', partitions: '3 / 3', rowsLoaded: '96 M', progress: 100, status: 'Loaded', category: 'Completed' },
  { table: 'products', stage: 'Loaded', partitions: '1 / 1', rowsLoaded: '1.2 M', progress: 100, status: 'Loaded', category: 'Completed' },
  { table: 'shipments', stage: 'Queued', partitions: '0 / 4', rowsLoaded: '0', progress: 0, status: 'Queued', category: 'Queued' },
];

export const FAILED_PARTITIONS = [
  { id: 'orders · P07', table: 'orders', stage: 'Loading', rows: '25.8 M', stagedParquet: true, error: 'Snowflake statement timeout 3600 s (warehouse queue deep)', retries: '0 / 3' },
  { id: 'orders · P11', table: 'orders', stage: 'Loading', rows: '25.8 M', stagedParquet: true, error: 'Snowflake statement timeout 3600 s (warehouse queue deep)', retries: '0 / 3' },
  { id: 'payments · P05', table: 'payments', stage: 'Extracting', rows: '25.4 M', stagedParquet: false, error: 'TCP connection reset by source SQL Server', retries: '1 / 3' },
  { id: 'payments · P09', table: 'payments', stage: 'Extracting', rows: '25.4 M', stagedParquet: false, error: 'Snapshot isolation timeout under CPU spike', retries: '1 / 3' },
  { id: 'audit_events · P07', table: 'audit_events', stage: 'Loading', rows: '26.3 M', stagedParquet: true, error: 'Transient S3 read checksum retry exhausted', retries: '2 / 3' },
  { id: 'inventory_snapshots · P01', table: 'inventory_snapshots', stage: 'Staging', rows: '64.0 M', stagedParquet: false, error: 'Worker OOM on wide XML column (exceeded 4 GB executor)', retries: '0 / 3' },
  { id: 'returns · P02', table: 'returns', stage: 'Loading', rows: '12.1 M', stagedParquet: true, error: 'Warehouse transient lock contention', retries: '1 / 3' },
];

export const LIVE_LOGS = [
  '22:14:08 LOAD orders P07 failed: statement timeout 3600 s',
  '22:14:08 LOAD orders P11 failed: statement timeout 3600 s',
  '22:13:41 EXTRACT payments P05 retry 1 of 3, connection reset',
  '22:12:55 LOAD order_items P24 ok · 24.4 M rows · 41 s',
  '22:12:10 STAGE audit_events P05 ok · 26.3 M rows · 1.1 GB',
  '21:58:02 THROTTLE extraction workers 32 to 24, source CPU 78%',
  '21:57:31 LOAD orders P06 ok · 25.8 M rows · 52 s',
  '21:55:07 EXTRACT order_items P29 ok · 24.4 M rows',
];

export const CONNECTIONS_LIST = [
  { id: 'conn-1', name: 'sales-sql-prod-01', engine: 'SQL Server 2019', role: 'Source · Read-only', secretRef: 'secret://vault/prod/sales-sql-prod-01', host: 'sales-sql-prod-01.corp.internal:1433', status: 'Healthy · 14 ms', lastTested: '2 min ago' },
  { id: 'conn-2', name: 'wh-analytics', engine: 'Snowflake', role: 'Destination · Loader', secretRef: 'secret://vault/prod/wh-analytics', host: 'xy48291.us-east-1.snowflakecomputing.com', status: 'Healthy · 38 ms', lastTested: '2 min ago' },
  { id: 'conn-3', name: 'dbx-unity-prod', engine: 'Databricks', role: 'Destination · Delta', secretRef: 'secret://vault/prod/dbx-unity-prod', host: 'adb-7491029.azuredatabricks.net', status: 'Healthy · 41 ms', lastTested: '18 min ago' },
  { id: 'conn-4', name: 'pg-billing-primary', engine: 'PostgreSQL 15', role: 'Source · CDC slot', secretRef: 'secret://vault/prod/pg-billing-primary', host: 'pg-billing.prod.internal:5432', status: 'Healthy · 9 ms', lastTested: '4 s ago' },
  { id: 'conn-5', name: 'ora-erp-prod', engine: 'Oracle 19c', role: 'Source · Read-only', secretRef: 'secret://vault/prod/ora-erp-prod', host: 'ora-erp.corp.internal:1521/ERPPROD', status: 'Discovering', lastTested: '8 min ago' },
  { id: 'conn-6', name: 's3-migration-staging', engine: 'Object Storage (S3)', role: 'Intermediate Staging', secretRef: 'secret://vault/prod/s3-migration-data', host: 's3://migration-data (us-east-1)', status: 'Healthy · writable', lastTested: '1 min ago' },
];
