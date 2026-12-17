import { useMemo, useState } from 'react';
import { StatusPill } from '../../shared/components/StatusPill';

export function DatatypeTemplateDialog({
  template,
  sourceType,
  destinationType,
  onClose,
  onSaveChanges,
  onSaveAsNew,
}) {
  const [name, setName] = useState(template?.name || 'Custom Datatype Template');
  const [rules, setRules] = useState(() => ({ ...(template?.rules || {}) }));
  const [search, setSearch] = useState('');
  const [newSourceType, setNewSourceType] = useState('');
  const [newTargetType, setNewTargetType] = useState('');
  const [saving, setSaving] = useState(false);

  const entries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.entries(rules)
      .filter(([src, rule]) => {
        if (!q) return true;
        return (
          src.toLowerCase().includes(q) ||
          (rule?.target || '').toLowerCase().includes(q) ||
          (rule?.canonical || '').toLowerCase().includes(q)
        );
      })
      .sort(([a], [b]) => a.localeCompare(b));
  }, [rules, search]);

  const handleRulePatch = (srcKey, patch) => {
    setRules((prev) => ({
      ...prev,
      [srcKey]: { ...(prev[srcKey] || {}), ...patch },
    }));
  };

  const handleAddRule = () => {
    const src = newSourceType.trim().toUpperCase();
    const tgt = newTargetType.trim().toUpperCase();
    if (!src || !tgt) return;
    setRules((prev) => ({
      ...prev,
      [src]: {
        canonical: tgt,
        target: tgt,
        status: src === tgt ? 'Exact' : 'Converted',
        warning: '',
      },
    }));
    setNewSourceType('');
    setNewTargetType('');
  };

  const handleSave = async (asNew = false) => {
    setSaving(true);
    try {
      if (asNew) {
        await onSaveAsNew({
          pathway_id: `${(sourceType || 'snowflake').toLowerCase()}_to_${(destinationType || 'databricks').toLowerCase()}`,
          name: name.trim() || `${template?.name || 'Template'} (Custom)`,
          base_template_id: template?.id || null,
          rules,
        });
      } else {
        await onSaveChanges(template.id, { name: name.trim(), rules });
      }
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
      <div
        className="wp-card"
        style={{
          width: 'min(920px, 96vw)',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          padding: 20,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 className="wp-card-title" style={{ margin: 0 }}>{template?.name || 'Datatype Knowledge Base'}</h2>
              <StatusPill variant="info">
                {sourceType} → {destinationType}
              </StatusPill>
              {template?.is_default && <StatusPill variant="neutral">Built-in default</StatusPill>}
            </div>
            <p className="wp-card-subtitle" style={{ marginTop: 4 }}>
              Datatype conversion rules used by AutoMapper when this template is applied.
            </p>
          </div>
          <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label className="input-field__label" htmlFor="kb-tpl-name">Template name</label>
            <input
              id="kb-tpl-name"
              className="wp-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="input-field__label" htmlFor="kb-tpl-search">Filter source or target type</label>
            <input
              id="kb-tpl-search"
              className="wp-input"
              placeholder="Filter source or target type..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Add rule row */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            padding: '8px 10px',
            background: '#f8fafc',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border-light)',
          }}
        >
          <input
            className="wp-input wp-mono"
            style={{ width: 180, height: 32, fontSize: '0.78rem' }}
            placeholder="Source type (e.g. NUMBER)"
            value={newSourceType}
            onChange={(e) => setNewSourceType(e.target.value)}
          />
          <input
            className="wp-input wp-mono"
            style={{ width: 200, height: 32, fontSize: '0.78rem' }}
            placeholder="Target type (e.g. DECIMAL(38,0))"
            value={newTargetType}
            onChange={(e) => setNewTargetType(e.target.value)}
          />
          <button
            type="button"
            className="wp-btn wp-btn--secondary wp-btn--sm"
            disabled={!newSourceType.trim() || !newTargetType.trim()}
            onClick={handleAddRule}
          >
            + Add rule
          </button>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginLeft: 'auto' }}>
            {entries.length} rules
          </span>
        </div>

        {/* Rules table */}
        <div style={{ overflowY: 'auto', flex: 1, border: '1px solid var(--color-border-light)', borderRadius: 'var(--radius-md)' }}>
          <table className="wp-table">
            <thead>
              <tr>
                <th>Source type</th>
                <th>Target type</th>
                <th>Canonical</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([srcKey, rule]) => (
                <tr key={srcKey}>
                  <td className="wp-mono" style={{ fontWeight: 600 }}>{srcKey}</td>
                  <td>
                    <input
                      className="wp-input wp-mono"
                      style={{ height: 28, fontSize: '0.76rem', width: 150 }}
                      placeholder="UNSUPPORTED"
                      value={rule?.target || ''}
                      onChange={(e) => handleRulePatch(srcKey, { target: e.target.value })}
                    />
                  </td>
                  <td className="wp-mono" style={{ fontSize: '0.76rem' }}>{rule?.canonical || srcKey}</td>
                  <td>
                    <select
                      className="wp-select"
                      style={{ height: 28, fontSize: '0.74rem', width: 115 }}
                      value={rule?.status || 'Converted'}
                      onChange={(e) => handleRulePatch(srcKey, { status: e.target.value })}
                    >
                      <option value="Exact">Exact</option>
                      <option value="Converted">Converted</option>
                      <option value="Unsupported">Unsupported</option>
                      <option value="MANUAL">MANUAL</option>
                    </select>
                  </td>
                  <td>
                    <input
                      className="wp-input"
                      style={{ height: 28, fontSize: '0.76rem' }}
                      placeholder="Optional notes..."
                      value={rule?.warning || ''}
                      onChange={(e) => handleRulePatch(srcKey, { warning: e.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="wp-btn wp-btn--secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="wp-btn wp-btn--secondary"
            disabled={saving}
            onClick={() => handleSave(true)}
          >
            Save as new template
          </button>
          {!template?.is_default && template?.id && (
            <button
              type="button"
              className="wp-btn wp-btn--primary"
              disabled={saving}
              onClick={() => handleSave(false)}
            >
              Save changes
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
