import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { JourneyFooter, StepGuideBanner } from '../../shared/components/StepJourneyChrome';

const RULE_TYPES = [
  { value: 'NOT_NULL', label: 'NOT_NULL — Reject or warn on null values' },
  { value: 'REGEX', label: 'REGEX — Match regular expression pattern' },
  { value: 'RANGE', label: 'RANGE — Numeric min / max bounds' },
  { value: 'ALLOWED_VALUES', label: 'ALLOWED_VALUES — Must match allowed list' },
];

const RULE_ACTIONS = [
  { value: 'QUARANTINE', label: 'QUARANTINE (route bad rows to Quarantine)' },
  { value: 'WARN', label: 'WARN (log warning, allow load)' },
];

function formatRuleEnglish(rule) {
  const params = rule?.params || {};
  if (params.description) return params.description;
  const col = rule?.column_name || 'Column';
  const type = (rule?.rule_type || '').toUpperCase();
  if (type === 'NOT_NULL') return `${col} is not nullable`;
  if (type === 'UNIQUE') return `${col} must be unique`;
  if (type === 'RANGE') {
    if (params.min != null && params.max != null) return `${col} between ${params.min} and ${params.max}`;
    if (params.min != null) return `${col} >= ${params.min}`;
    if (params.max != null) return `${col} <= ${params.max}`;
    return `${col} in valid range`;
  }
  if (type === 'MAX_LENGTH' && params.max_length != null) return `${col} max length ${params.max_length}`;
  if ((type === 'ALLOWED_VALUES' || type === 'ACCEPTED_VALUES') && Array.isArray(params.values)) {
    return `${col} in (${params.values.join(', ')})`;
  }
  if (type === 'REGEX') return `${col} matches pattern`;
  return `${col} (${type || 'rule'})`;
}

export function DataQualityRulesPage({ migration, onNavigate }) {
  const [rules, setRules] = useState([]);
  const [tables, setTables] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedRule, setSelectedRule] = useState(null);

  // Form state
  const [tableFqn, setTableFqn] = useState('');
  const [columnName, setColumnName] = useState('');
  const [ruleType, setRuleType] = useState('NOT_NULL');
  const [action, setAction] = useState('QUARANTINE');
  const [enabled, setEnabled] = useState(true);
  const [regexPattern, setRegexPattern] = useState('');
  const [rangeMin, setRangeMin] = useState('');
  const [rangeMax, setRangeMax] = useState('');
  const [allowedValuesInput, setAllowedValuesInput] = useState('');
  const [ruleText, setRuleText] = useState('');
  const [useStructured, setUseStructured] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const { enqueueSnackbar } = useUI();
  const migrationId = migration?.id;

  const loadData = useCallback(async () => {
    if (!migrationId) return;
    try {
      const [rulesRes, compatRes] = await Promise.all([
        migrationApi.listQualityRules(migrationId, { skipLoader: true }).catch(() => []),
        migrationApi.getCompatibility(migrationId, { skipLoader: true }).catch(() => []),
      ]);
      setRules(Array.isArray(rulesRes) ? rulesRes : []);
      const tbls = Array.isArray(compatRes)
        ? compatRes.filter((c) => c.object_type === 'table' && !c.excluded)
        : [];
      setTables(tbls);
      if (tbls.length > 0) {
        setTableFqn((prev) => (prev && tbls.some((t) => t.source_fqn === prev) ? prev : tbls[0].source_fqn));
      }
    } catch {
      // ignore initial fetch error
    }
  }, [migrationId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadData]);

  const selectedTableObj = useMemo(
    () => tables.find((t) => t.source_fqn === tableFqn) || null,
    [tables, tableFqn],
  );

  const availableColumns = useMemo(
    () => selectedTableObj?.target_schema?.columns || [],
    [selectedTableObj],
  );

  const effectiveColumnName = useMemo(() => {
    if (availableColumns.length === 0) return columnName;
    return availableColumns.some((c) => c.name === columnName)
      ? columnName
      : availableColumns[0].name;
  }, [availableColumns, columnName]);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        (r.table_fqn || '').toLowerCase().includes(q) ||
        (r.column_name || '').toLowerCase().includes(q) ||
        (r.rule_type || '').toLowerCase().includes(q),
    );
  }, [rules, search]);

  if (!migration) {
    return (
      <div className="wp-page">
        <section className="wp-card">
          <h2 className="wp-card-title">No migration selected</h2>
        </section>
      </div>
    );
  }

  const handleCreateRule = async (e) => {
    e.preventDefault();
    const trimmedTable = tableFqn.trim();
    const trimmedCol = effectiveColumnName.trim();
    if (!trimmedTable || !trimmedCol) {
      enqueueSnackbar('Table and column name are required.', { variant: 'warning' });
      return;
    }

    if (!useStructured) {
      const trimmedText = ruleText.trim();
      if (!trimmedText) {
        enqueueSnackbar('Please describe the rule in plain English.', { variant: 'warning' });
        return;
      }
      setSubmitting(true);
      try {
        const created = await migrationApi.parseQualityRule(migration.id, {
          table_fqn: trimmedTable,
          column_name: trimmedCol,
          rule_text: trimmedText,
          action,
          enabled,
        });
        setRules((prev) => [created, ...prev]);
        setRuleText('');
        enqueueSnackbar(`Added rule: ${formatRuleEnglish(created)}`, { variant: 'success' });
      } catch (err) {
        enqueueSnackbar(formatApiError(err, 'Failed to parse and create data quality rule.'), { variant: 'error' });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    let params = {};
    if (ruleType === 'REGEX') {
      if (!regexPattern.trim()) {
        enqueueSnackbar('Please provide a regex pattern.', { variant: 'warning' });
        return;
      }
      params = { pattern: regexPattern.trim() };
    } else if (ruleType === 'RANGE') {
      const hasMin = rangeMin !== '' && !Number.isNaN(Number(rangeMin));
      const hasMax = rangeMax !== '' && !Number.isNaN(Number(rangeMax));
      if (!hasMin && !hasMax) {
        enqueueSnackbar('Please enter at least a minimum or maximum numeric bound.', { variant: 'warning' });
        return;
      }
      if (hasMin && hasMax && Number(rangeMin) > Number(rangeMax)) {
        enqueueSnackbar('Range minimum cannot be greater than maximum.', { variant: 'warning' });
        return;
      }
      params = {
        ...(hasMin ? { min: Number(rangeMin) } : {}),
        ...(hasMax ? { max: Number(rangeMax) } : {}),
      };
    } else if (ruleType === 'ALLOWED_VALUES') {
      const values = allowedValuesInput
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      if (values.length === 0) {
        enqueueSnackbar('Please enter at least one comma-separated allowed value.', { variant: 'warning' });
        return;
      }
      params = { values };
    }

    setSubmitting(true);
    try {
      const created = await migrationApi.createQualityRule(migration.id, {
        table_fqn: trimmedTable,
        column_name: trimmedCol,
        rule_type: ruleType,
        params,
        action,
        enabled,
      });
      setRules((prev) => [created, ...prev]);
      setRegexPattern('');
      setRangeMin('');
      setRangeMax('');
      setAllowedValuesInput('');
      enqueueSnackbar(`Added ${ruleType} rule on ${trimmedTable}.${trimmedCol}.`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to create data quality rule.'), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRule = async (rule) => {
    try {
      await migrationApi.deleteQualityRule(migration.id, rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      enqueueSnackbar(`Deleted rule on ${rule.table_fqn}.${rule.column_name}.`, { variant: 'info' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to delete rule.'), { variant: 'error' });
    }
  };

  const enabledCount = rules.filter((r) => r.enabled).length;
  const quarantineCount = rules.filter((r) => r.action === 'QUARANTINE').length;
  const warnCount = rules.filter((r) => r.action === 'WARN').length;

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <div className="wp-eyebrow">
            <span>STEP 4 OF 9 · DATA QUALITY RULES</span>
          </div>
          <h1 className="wp-page-title">Data Quality Rules</h1>
          <p className="wp-page-subtitle">
            Define column-level validation rules evaluated automatically during PySpark execution.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--secondary" onClick={loadData}>
            Refresh
          </button>
          <button type="button" className="wp-btn wp-btn--primary" onClick={() => onNavigate('plan')}>
            Continue to Plan & waves
          </button>
        </div>
      </div>

      <StepGuideBanner
        stepLabel="Step 4 · Data Quality Rules (Optional)"
        prerequisites="Tables discovered and mapped in Step 3 (Mappings)."
        nextAction="Add any NOT_NULL, REGEX, RANGE, or ALLOWED_VALUES rules per table/column, then proceed to Step 5 (Plan & waves). Rules with QUARANTINE action automatically route failing rows to Quarantine during execution."
      />

      <div className="wp-grid-4">
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Total rules</div>
          <div className="wp-kpi-value">{rules.length}</div>
          <div className="wp-kpi-sub">{tables.length} mapped tables available</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Enabled</div>
          <div className="wp-kpi-value">{enabledCount}</div>
          <div className="wp-kpi-sub">{rules.length - enabledCount} disabled</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Quarantine action</div>
          <div className="wp-kpi-value">{quarantineCount}</div>
          <div className="wp-kpi-sub">Routes bad rows to Quarantine</div>
        </div>
        <div className="wp-kpi-card">
          <div className="wp-kpi-label">Warn action</div>
          <div className="wp-kpi-value">{warnCount}</div>
          <div className="wp-kpi-sub">Logs warnings without holding rows</div>
        </div>
      </div>

      <div className="wp-grid-main-aside">
        <section className="wp-card wp-card--flush">
          <div
            className="wp-card-header"
            style={{ padding: '16px 20px 12px', marginBottom: 0, flexWrap: 'wrap', gap: 10 }}
          >
            <div>
              <h2 className="wp-card-title">Data Quality Rules ({filteredRules.length})</h2>
              <p className="wp-card-subtitle">Evaluated automatically during PySpark data transfer</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="wp-btn wp-btn--primary wp-btn--sm"
                onClick={async () => {
                  try {
                    const res = await migrationApi.suggestQualityRules(migration.id);
                    setRules(res.rules || []);
                    enqueueSnackbar(`Suggested ${res.suggested_count} rule(s).`, { variant: 'success' });
                  } catch (err) {
                    enqueueSnackbar(formatApiError(err, 'Failed to suggest rules.'), { variant: 'error' });
                  }
                }}
              >
                Auto-suggest rules
              </button>
              <input
                className="wp-input"
                style={{ width: 220, height: 32, fontSize: '0.8rem' }}
                placeholder="Filter by table, column, type..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Dimension</th>
                  <th>Rule</th>
                  <th>Severity</th>

                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredRules.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 26, color: 'var(--color-text-muted)' }}>
                      {rules.length === 0
                        ? 'No data quality rules configured yet. Click Auto-suggest rules or add one on the right.'
                        : 'No rules match this filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredRules.map((rule) => (
                    <tr
                      key={rule.id}
                      className={`is-clickable ${selectedRule?.id === rule.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedRule(rule)}
                    >
                      <td className="wp-mono" style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {rule.table_fqn}
                      </td>
                      <td>
                        <StatusPill variant="neutral">{rule.dimension || 'validity'}</StatusPill>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>
                        {formatRuleEnglish(rule)}
                      </td>
                      <td>
                        <StatusPill
                          variant={(rule.severity || '').toLowerCase() === 'error' || rule.action === 'QUARANTINE' ? 'error' : 'warning'}
                          dot
                        >
                          {rule.severity || (rule.action === 'QUARANTINE' ? 'Error' : 'Warning')}
                        </StatusPill>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="wp-btn wp-btn--danger wp-btn--sm"
                          onClick={() => handleDeleteRule(rule)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {selectedRule && (
            <div style={{ padding: '12px 20px', background: '#f8fafc', borderTop: '1px solid var(--color-border-light)', fontSize: '0.8rem' }}>
              <strong>Reason ({selectedRule.column_name} · {selectedRule.rule_type}):</strong>{' '}
              <span style={{ color: 'var(--color-text-secondary)' }}>
                {selectedRule.rationale || 'Configured data quality check.'}
              </span>
            </div>
          )}
        </section>

        <section className="wp-card">
          <div className="wp-card-header">
            <h2 className="wp-card-title">Add quality rule</h2>
            <StatusPill variant="neutral">Per column</StatusPill>
          </div>

          <form onSubmit={handleCreateRule} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="input-field__label" htmlFor="dq-table">
                Table FQN
              </label>
              {tables.length > 0 ? (
                <select
                  id="dq-table"
                  className="wp-select wp-mono"
                  value={tableFqn}
                  onChange={(e) => setTableFqn(e.target.value)}
                >
                  {tables.map((t) => (
                    <option key={t.id || t.source_fqn} value={t.source_fqn}>
                      {t.source_fqn}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="dq-table"
                  className="wp-input wp-mono"
                  placeholder="TEST_DATABASE.APP.CUSTOMERS"
                  value={tableFqn}
                  onChange={(e) => setTableFqn(e.target.value)}
                />
              )}
            </div>

            <div>
              <label className="input-field__label" htmlFor="dq-column">
                Column name
              </label>
              {availableColumns.length > 0 ? (
                <select
                  id="dq-column"
                  className="wp-select wp-mono"
                  value={effectiveColumnName}
                  onChange={(e) => setColumnName(e.target.value)}
                >
                  {availableColumns.map((col) => (
                    <option key={col.name} value={col.name}>
                      {col.name} ({col.source_type})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="dq-column"
                  className="wp-input wp-mono"
                  placeholder="EMAIL"
                  value={columnName}
                  onChange={(e) => setColumnName(e.target.value)}
                />
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="input-field__label" htmlFor="dq-plain-text" style={{ margin: 0 }}>
                {useStructured ? 'Rule type' : 'Rule in plain English'}
              </label>
              <button
                type="button"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-brand-primary)',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                  padding: 0,
                }}
                onClick={() => setUseStructured((v) => !v)}
              >
                {useStructured ? 'Use plain English' : 'Use structured mode'}
              </button>
            </div>

            {!useStructured ? (
              <textarea
                id="dq-plain-text"
                className="wp-input"
                rows={3}
                style={{ resize: 'vertical', padding: '8px 10px' }}
                placeholder="e.g. must be greater than 0, or must not be empty, or must be unique"
                value={ruleText}
                onChange={(e) => setRuleText(e.target.value)}
              />
            ) : (
              <div>
                <select
                  id="dq-type"
                  className="wp-select"
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value)}
                >
                  {RULE_TYPES.map((rt) => (
                    <option key={rt.value} value={rt.value}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {ruleType === 'REGEX' && (
              <div>
                <label className="input-field__label" htmlFor="dq-regex">
                  Regex pattern
                </label>
                <input
                  id="dq-regex"
                  className="wp-input wp-mono"
                  placeholder="^[^@]+@[^@]+\.[^@]+$"
                  value={regexPattern}
                  onChange={(e) => setRegexPattern(e.target.value)}
                />
              </div>
            )}

            {ruleType === 'RANGE' && (
              <div className="wp-grid-2">
                <div>
                  <label className="input-field__label" htmlFor="dq-min">
                    Min
                  </label>
                  <input
                    id="dq-min"
                    type="number"
                    step="any"
                    className="wp-input"
                    placeholder="0"
                    value={rangeMin}
                    onChange={(e) => setRangeMin(e.target.value)}
                  />
                </div>
                <div>
                  <label className="input-field__label" htmlFor="dq-max">
                    Max
                  </label>
                  <input
                    id="dq-max"
                    type="number"
                    step="any"
                    className="wp-input"
                    placeholder="100"
                    value={rangeMax}
                    onChange={(e) => setRangeMax(e.target.value)}
                  />
                </div>
              </div>
            )}

            {ruleType === 'ALLOWED_VALUES' && (
              <div>
                <label className="input-field__label" htmlFor="dq-allowed">
                  Allowed values (comma-separated)
                </label>
                <input
                  id="dq-allowed"
                  className="wp-input wp-mono"
                  placeholder="ACTIVE, PENDING, CLOSED"
                  value={allowedValuesInput}
                  onChange={(e) => setAllowedValuesInput(e.target.value)}
                />
              </div>
            )}

            <div>
              <label className="input-field__label" htmlFor="dq-action">
                Action on failure
              </label>
              <select
                id="dq-action"
                className="wp-select"
                value={action}
                onChange={(e) => setAction(e.target.value)}
              >
                {RULE_ACTIONS.map((act) => (
                  <option key={act.value} value={act.value}>
                    {act.label}
                  </option>
                ))}
              </select>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8125rem' }}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>Rule enabled</span>
            </label>

            <button
              type="submit"
              className="wp-btn wp-btn--primary"
              disabled={submitting}
              style={{ width: '100%', marginTop: 4 }}
            >
              {submitting ? 'Creating rule...' : 'Add quality rule'}
            </button>
          </form>
        </section>
      </div>

      <JourneyFooter
        prev={{ id: 'analyze', label: '3. Mappings' }}
        currentLabel="Step 4 · Data Quality Rules"
        next={{ id: 'plan', label: '5. Plan & Waves' }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
