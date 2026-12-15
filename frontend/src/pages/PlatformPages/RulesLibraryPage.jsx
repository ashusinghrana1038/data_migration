import { useCallback, useEffect, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';

export function RulesLibraryPage({ pathwaysInfo }) {
  const [templates, setTemplates] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [rulesJson, setRulesJson] = useState('{}');
  const { enqueueSnackbar } = useUI();

  const loadTemplates = useCallback(async () => {
    try {
      const list = await migrationApi.listTemplates(
        { source_type: 'snowflake', destination_type: 'databricks' },
        { skipLoader: true },
      );
      const arr = Array.isArray(list) ? list : [];
      setTemplates(arr);
      if (arr.length > 0 && !selectedId) {
        setSelectedId(arr[0].id);
        setNameInput(arr[0].name || '');
        setDescInput(arr[0].description || '');
        setRulesJson(JSON.stringify(arr[0].rules || {}, null, 2));
      }
    } catch {
      // ignore if offline
    }
  }, [selectedId]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadTemplates();
    }, 0);
    return () => clearTimeout(id);
  }, [loadTemplates]);

  const selected = templates.find((t) => t.id === selectedId) || templates[0] || null;

  const handleSelect = (tpl) => {
    setSelectedId(tpl.id);
    setNameInput(tpl.name || '');
    setDescInput(tpl.description || '');
    setRulesJson(JSON.stringify(tpl.rules || {}, null, 2));
  };

  const handleCreateCustom = async () => {
    try {
      const pathwayId = pathwaysInfo?.pathways?.[0]?.pathway_id || 'snowflake_to_databricks';
      const defaultTpl = templates.find((t) => t.is_default);
      const created = await migrationApi.createTemplate({
        pathway_id: pathwayId,
        name: `Custom Template ${templates.length + 1}`,
        description: 'Custom datatype mapping overrides',
        base_template_id: defaultTpl?.id || null,
        rules: {
          VARIANT: { canonical: 'JSON', target: 'STRING', status: 'Converted' },
        },
      });
      enqueueSnackbar(`Created template "${created.name}".`, { variant: 'success' });
      await loadTemplates();
      handleSelect(created);
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to create template.'), { variant: 'error' });
    }
  };

  const handleSaveTemplate = async () => {
    if (!selected) return;
    let parsedRules;
    try {
      parsedRules = JSON.parse(rulesJson);
    } catch {
      enqueueSnackbar('Invalid JSON in datatype rules.', { variant: 'error' });
      return;
    }

    try {
      const updated = await migrationApi.updateTemplate(selected.id, {
        name: nameInput,
        description: descInput,
        ...(selected.is_default ? {} : { rules: parsedRules }),
      });
      setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      enqueueSnackbar(`Saved "${updated.name}".`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Failed to update template.'), { variant: 'error' });
    }
  };

  return (
    <div className="wp-page">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Knowledge Base & Rules library</h1>
          <p className="wp-page-subtitle">
            Reusable per-pathway datatype mapping templates from `/api/v1/knowledge-base/templates`.
          </p>
        </div>
        <div className="wp-header-actions">
          <button type="button" className="wp-btn wp-btn--primary" onClick={handleCreateCustom}>
            New custom template
          </button>
        </div>
      </div>

      <div className="wp-grid-main-aside">
        <section className="wp-card wp-card--flush">
          <div className="wp-table-wrap">
            <table className="wp-table">
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Pathway</th>
                  <th>Type</th>
                  <th>Rules</th>
                </tr>
              </thead>
              <tbody>
                {templates.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}>
                      No Knowledge Base templates loaded.
                    </td>
                  </tr>
                ) : (
                  templates.map((t) => (
                    <tr
                      key={t.id}
                      className={`is-clickable ${selected?.id === t.id ? 'is-selected' : ''}`}
                      onClick={() => handleSelect(t)}
                    >
                      <td><strong>{t.name}</strong></td>
                      <td className="wp-mono" style={{ fontSize: '0.78rem' }}>{t.pathway_id}</td>
                      <td>
                        <StatusPill variant={t.is_default ? 'success' : 'info'}>
                          {t.is_default ? 'Built-in default' : 'Custom'}
                        </StatusPill>
                      </td>
                      <td>{Object.keys(t.rules || {}).length}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {selected && (
          <section className="wp-card">
            <div className="wp-card-header">
              <h2 className="wp-card-title">{selected.name}</h2>
              <StatusPill variant={selected.is_default ? 'success' : 'info'}>
                {selected.is_default ? 'Read-only rules' : 'Editable'}
              </StatusPill>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label className="input-field__label" htmlFor="tpl-name">Name</label>
                <input id="tpl-name" className="wp-input" value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
              </div>
              <div>
                <label className="input-field__label" htmlFor="tpl-desc">Description</label>
                <input id="tpl-desc" className="wp-input" value={descInput} onChange={(e) => setDescInput(e.target.value)} />
              </div>
              <div>
                <label className="input-field__label" htmlFor="tpl-rules">Rules JSON</label>
                <textarea
                  id="tpl-rules"
                  className="wp-textarea wp-mono"
                  rows={10}
                  value={rulesJson}
                  disabled={selected.is_default}
                  onChange={(e) => setRulesJson(e.target.value)}
                />
              </div>
              <button type="button" className="wp-btn wp-btn--primary" onClick={handleSaveTemplate}>
                Save template
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
