import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useUI } from '../../hooks/useUI';
import { formatApiError, migrationApi } from '../../services/migrationApi';
import { StatusPill } from '../../shared/components/StatusPill';
import { getMigrationStatusVariant } from '../../utils/statusVariant';
import './DependencyGraphView.css';

const TYPE_META = {
  primary_key: { label: 'Primary Keys', color: '#0369a1' },
  foreign_key: { label: 'Foreign Keys', color: '#6d28d9' },
  constraint: { label: 'Constraints', color: '#7f1d1d' },
  function: { label: 'Functions', color: '#b45309' },
  pipe: { label: 'Pipes', color: '#4c1d95' },
  procedure: { label: 'Procedures', color: '#92400e' },
  sequence: { label: 'Sequences', color: '#0f766e' },
  stage: { label: 'Stages', color: '#475569' },
  stream: { label: 'Streams', color: '#334155' },
  table: { label: 'Tables', color: '#7c2d12' },
  task: { label: 'Tasks', color: '#581c87' },
  view: { label: 'Views', color: '#9d174d' },
  schema: { label: 'Schemas', color: '#1d4ed8' },
};

function getNodeScopeLabel(node) {
  const parts = (node.id || '').split('.');
  if (parts.length >= 2) {
    return `${parts[0]}.${parts[1]}`;
  }
  return node.type;
}

function getEdgeStyle(relationship) {
  if (relationship === 'CONTAINS') return 'dotted';
  if (relationship === 'REFERENCED_BY' || relationship === 'TRIGGERED_BY') return 'dashed';
  return 'solid';
}

export function DependencyGraphView({ migration }) {
  const [graph, setGraph] = useState(null);
  const [selectedType, setSelectedType] = useState('all');
  const [selectedScope, setSelectedScope] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [hideIsolated, setHideIsolated] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [hoveredId, setHoveredId] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [svgPaths, setSvgPaths] = useState([]);
  const [svgSize, setSvgSize] = useState({ width: 800, height: 400 });

  const stageRef = useRef(null);
  const nodeRefs = useRef(new Map());
  const { enqueueSnackbar } = useUI();

  const migrationId = migration?.id;

  const fetchGraph = useCallback(async () => {
    if (!migrationId) return;
    try {
      const data = await migrationApi.getDependencyGraph(migrationId, { skipLoader: true });
      setGraph(data);
    } catch (err) {
      enqueueSnackbar(formatApiError(err, 'Unable to load dependency graph.'), {
        variant: 'warning',
      });
      setGraph(null);
    }
  }, [migrationId, enqueueSnackbar]);

  useEffect(() => {
    const id = setTimeout(() => {
      void fetchGraph();
    }, 0);
    return () => clearTimeout(id);
  }, [fetchGraph]);

  const rawNodes = useMemo(() => graph?.nodes || [], [graph]);
  const rawEdges = useMemo(() => graph?.edges || [], [graph]);

  // Identify nodes that participate in at least one edge
  const connectedNodeIds = useMemo(() => {
    const set = new Set();
    rawEdges.forEach((e) => {
      set.add(e.source);
      set.add(e.target);
    });
    return set;
  }, [rawEdges]);

  const isolatedCount = useMemo(
    () => rawNodes.filter((n) => !connectedNodeIds.has(n.id)).length,
    [rawNodes, connectedNodeIds],
  );

  // Type summary counts across all nodes
  const typeCounts = useMemo(() => {
    const counts = {};
    rawNodes.forEach((n) => {
      const key = (n.type || 'other').toLowerCase();
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [rawNodes]);

  // Constraint sub-counts if constraints exist
  const constraintBreakdown = useMemo(() => {
    let fk = 0;
    let pk = 0;
    rawNodes.forEach((n) => {
      if ((n.type || '').toLowerCase() === 'constraint') {
        if ((n.label || '').toUpperCase().startsWith('FK_')) fk += 1;
        else pk += 1;
      }
    });
    return { fk, pk };
  }, [rawNodes]);

  // Distinct DB.SCHEMA scopes for dropdown
  const scopeOptions = useMemo(() => {
    const set = new Set();
    rawNodes.forEach((n) => {
      const parts = (n.id || '').split('.');
      if (parts.length >= 2) set.add(`${parts[0]}.${parts[1]}`);
    });
    return ['All', ...Array.from(set).sort()];
  }, [rawNodes]);

  // Filtered nodes
  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawNodes.filter((n) => {
      if (hideIsolated && !connectedNodeIds.has(n.id)) return false;
      if (selectedType !== 'all' && (n.type || '').toLowerCase() !== selectedType) return false;
      if (selectedScope !== 'All') {
        const scopePrefix = `${selectedScope}.`;
        if (n.id !== selectedScope && !n.id.startsWith(scopePrefix)) return false;
      }
      if (q) {
        const hit =
          (n.label || '').toLowerCase().includes(q) ||
          (n.id || '').toLowerCase().includes(q) ||
          (n.type || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [rawNodes, hideIsolated, connectedNodeIds, selectedType, selectedScope, searchQuery]);

  const visibleNodeIdSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes],
  );

  // Visible edges where both ends are visible
  const visibleEdges = useMemo(
    () =>
      rawEdges.filter(
        (e) => visibleNodeIdSet.has(e.source) && visibleNodeIdSet.has(e.target),
      ),
    [rawEdges, visibleNodeIdSet],
  );

  // Compute dependency levels (longest path from root prerequisite -> dependent)
  const { levels, nodeLevelMap } = useMemo(() => {
    const levelMap = new Map();
    visibleNodes.forEach((n) => levelMap.set(n.id, 0));

    // Relax edges iteratively (up to |V| passes to safely handle any cycles)
    const maxPasses = Math.max(1, visibleNodes.length);
    for (let pass = 0; pass < maxPasses; pass += 1) {
      let changed = false;
      visibleEdges.forEach((e) => {
        const srcLvl = levelMap.get(e.source) ?? 0;
        const tgtLvl = levelMap.get(e.target) ?? 0;
        if (tgtLvl <= srcLvl) {
          levelMap.set(e.target, srcLvl + 1);
          changed = true;
        }
      });
      if (!changed) break;
    }

    const grouped = new Map();
    visibleNodes.forEach((n) => {
      const lvl = levelMap.get(n.id) ?? 0;
      if (!grouped.has(lvl)) grouped.set(lvl, []);
      grouped.get(lvl).push(n);
    });

    const sortedLevels = Array.from(grouped.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([level, nodes]) => ({
        level,
        nodes: nodes.sort((a, b) => (a.label || '').localeCompare(b.label || '')),
      }));

    return { levels: sortedLevels, nodeLevelMap: levelMap };
  }, [visibleNodes, visibleEdges]);

  // Adjacency maps for hover tracing & details panel
  const { prerequisitesOf, dependentsOf } = useMemo(() => {
    const prereq = new Map();
    const deps = new Map();
    rawEdges.forEach((e) => {
      if (!prereq.has(e.target)) prereq.set(e.target, []);
      prereq.get(e.target).push({ id: e.source, relationship: e.relationship });

      if (!deps.has(e.source)) deps.set(e.source, []);
      deps.get(e.source).push({ id: e.target, relationship: e.relationship });
    });
    return { prerequisitesOf: prereq, dependentsOf: deps };
  }, [rawEdges]);

  const activeTraceId = hoveredId || selectedNodeId;

  const tracedNodeSet = useMemo(() => {
    if (!activeTraceId) return null;
    const set = new Set([activeTraceId]);
    (prerequisitesOf.get(activeTraceId) || []).forEach((p) => set.add(p.id));
    (dependentsOf.get(activeTraceId) || []).forEach((d) => set.add(d.id));
    return set;
  }, [activeTraceId, prerequisitesOf, dependentsOf]);

  // Measure DOM card positions & build smooth SVG Bezier paths (arrow points dependent -> prerequisite)
  const recomputePaths = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const stageRect = stageEl.getBoundingClientRect();
    const scale = zoom / 100;
    const width = stageEl.scrollWidth;
    const height = stageEl.scrollHeight;
    setSvgSize({ width, height });

    const paths = [];
    visibleEdges.forEach((edge, idx) => {
      const prereqEl = nodeRefs.current.get(edge.source);
      const dependentEl = nodeRefs.current.get(edge.target);
      if (!prereqEl || !dependentEl) return;

      const pRect = prereqEl.getBoundingClientRect();
      const dRect = dependentEl.getBoundingClientRect();

      // Convert viewport coords back to unscaled stage coords
      const x1 = (dRect.left - stageRect.left) / scale;
      const y1 = (dRect.top - stageRect.top + dRect.height / 2) / scale;
      const x2 = (pRect.right - stageRect.left) / scale;
      const y2 = (pRect.top - stageRect.top + pRect.height / 2) / scale;

      let d;
      if (x1 >= x2) {
        const dx = Math.max(28, (x1 - x2) * 0.5);
        d = `M ${x1} ${y1} C ${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`;
      } else {
        // Fallback curve if nodes happen to be in same or reversed column
        const sx = (dRect.right - stageRect.left) / scale;
        const ex = (pRect.left - stageRect.left) / scale;
        const offset = 36;
        d = `M ${sx} ${y1} C ${sx + offset} ${y1}, ${ex - offset} ${y2}, ${ex} ${y2}`;
      }

      const isEdgeHighlighted =
        activeTraceId &&
        ((edge.source === activeTraceId && visibleNodeIdSet.has(edge.target)) ||
          (edge.target === activeTraceId && visibleNodeIdSet.has(edge.source)));

      paths.push({
        key: `${edge.source}->${edge.target}-${edge.relationship}-${idx}`,
        d,
        style: getEdgeStyle(edge.relationship),
        highlighted: Boolean(isEdgeHighlighted),
        dimmed: Boolean(activeTraceId && !isEdgeHighlighted),
      });
    });

    setSvgPaths(paths);
  }, [visibleEdges, zoom, activeTraceId, visibleNodeIdSet]);

  useLayoutEffect(() => {
    recomputePaths();
  }, [recomputePaths, levels]);

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => recomputePaths());
    observer.observe(stageEl);
    return () => observer.disconnect();
  }, [recomputePaths]);

  const setNodeRef = (id) => (el) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  };

  const selectedNode = rawNodes.find((n) => n.id === selectedNodeId) || null;
  const orderIndexMap = useMemo(() => {
    const m = new Map();
    (graph?.execution_order || []).forEach((fqn, i) => m.set(fqn, i + 1));
    return m;
  }, [graph]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="dep-graph-card">
        {/* Header */}
        <div className="dep-graph-top">
          <div className="dep-graph-title-group">
            <h2 className="dep-graph-title">Dependency graph</h2>
            <span className="dep-graph-subtitle">
              {migration?.name || 'discovery'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="dep-graph-stats">
              {visibleNodes.length} objects · {visibleEdges.length} dependencies · {levels.length} levels
            </span>
            <button type="button" className="wp-btn wp-btn--secondary wp-btn--sm" onClick={fetchGraph}>
              Refresh
            </button>
          </div>
        </div>

        {/* Object type filter pills */}
        <div className="dep-graph-type-bar">
          <button
            type="button"
            className={`dep-type-pill ${selectedType === 'all' ? 'is-active' : ''}`}
            onClick={() => setSelectedType('all')}
          >
            All {rawNodes.length}
          </button>
          {Object.entries(typeCounts)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([typeKey, count]) => {
              const meta = TYPE_META[typeKey] || { label: typeKey, color: '#64748b' };
              return (
                <button
                  key={typeKey}
                  type="button"
                  className={`dep-type-pill ${selectedType === typeKey ? 'is-active' : ''}`}
                  onClick={() => setSelectedType(selectedType === typeKey ? 'all' : typeKey)}
                >
                  <span className="dep-type-dot" style={{ backgroundColor: meta.color }} />
                  <span>{meta.label}</span>
                  <span style={{ opacity: 0.7 }}>{count}</span>
                </button>
              );
            })}

          {(constraintBreakdown.fk > 0 || constraintBreakdown.pk > 0) && (
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
              <span>Constraints:</span>
              <StatusPill variant="neutral">Foreign keys {constraintBreakdown.fk}</StatusPill>
              <StatusPill variant="neutral">Primary keys {constraintBreakdown.pk}</StatusPill>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="dep-graph-controls">
          <select
            aria-label="Filter by schema"
            className="wp-select"
            style={{ width: 200 }}
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
          >
            {scopeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'All' ? 'All databases / schemas' : opt}
              </option>
            ))}
          </select>

          <input
            type="search"
            className="wp-input"
            style={{ width: 210 }}
            placeholder="Find object..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Find object in dependency graph"
          />

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.8rem', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={hideIsolated}
              onChange={(e) => setHideIsolated(e.target.checked)}
            />
            <span>Hide objects without dependencies ({isolatedCount})</span>
          </label>

          <div className="dep-zoom-group" style={{ marginLeft: 'auto' }}>
            <button
              type="button"
              className="dep-zoom-btn"
              onClick={() => setZoom((z) => Math.max(60, z - 10))}
              aria-label="Zoom out"
            >
              −
            </button>
            <span className="dep-zoom-label">{zoom}%</span>
            <button
              type="button"
              className="dep-zoom-btn"
              onClick={() => setZoom((z) => Math.min(140, z + 10))}
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="dep-graph-legend">
          <span className="dep-legend-item">
            <span className="dep-legend-line" />
            <span>depends on / foreign key</span>
          </span>
          <span className="dep-legend-item">
            <span className="dep-legend-line dep-legend-line--dashed" />
            <span>references (view / code)</span>
          </span>
          <span className="dep-legend-item">
            <span className="dep-legend-line dep-legend-line--dotted" />
            <span>contains / constraint of table</span>
          </span>
          <span>
            Arrows point to what an object depends on; columns are dependency levels (left = no dependencies). Hover to trace, click for details.
          </span>
        </div>

        {/* Graph Canvas */}
        <div className="dep-graph-viewport">
          {levels.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
              {rawNodes.length === 0
                ? 'No dependency graph objects found yet. Run Discovery in Step 2 first.'
                : 'No objects match the current filters. Try unchecking "Hide objects without dependencies".'}
            </div>
          ) : (
            <div
              ref={stageRef}
              className="dep-graph-stage"
              style={{ transform: `scale(${zoom / 100})` }}
            >
              <svg
                className="dep-graph-svg"
                width={svgSize.width}
                height={svgSize.height}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="dep-arrow-default"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#6b5b64" />
                  </marker>
                  <marker
                    id="dep-arrow-active"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6.5"
                    markerHeight="6.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#2457e6" />
                  </marker>
                </defs>

                {svgPaths.map((p) => (
                  <path
                    key={p.key}
                    d={p.d}
                    fill="none"
                    stroke={p.highlighted ? '#2457e6' : '#6b5b64'}
                    strokeWidth={p.highlighted ? 2.1 : 1.35}
                    strokeOpacity={p.dimmed ? 0.16 : p.highlighted ? 1 : 0.78}
                    strokeDasharray={
                      p.style === 'dashed'
                        ? '5 4'
                        : p.style === 'dotted'
                          ? '2 3.5'
                          : undefined
                    }
                    markerEnd={
                      p.highlighted ? 'url(#dep-arrow-active)' : 'url(#dep-arrow-default)'
                    }
                  />
                ))}
              </svg>

              <div className="dep-graph-columns">
                {levels.map((col) => (
                  <div key={col.level} className="dep-level-col">
                    <div className="dep-level-header">
                      {col.level === 0 ? 'LEVEL 0 · NO DEPENDENCIES' : `LEVEL ${col.level}`}
                    </div>
                    {col.nodes.map((node) => {
                      const typeKey = (node.type || '').toLowerCase();
                      const dotColor = TYPE_META[typeKey]?.color || '#64748b';
                      const isSelected = selectedNodeId === node.id;
                      const isHighlighted = Boolean(
                        tracedNodeSet && tracedNodeSet.has(node.id) && !isSelected,
                      );
                      const isDimmed = Boolean(tracedNodeSet && !tracedNodeSet.has(node.id));

                      return (
                        <button
                          key={node.id}
                          ref={setNodeRef(node.id)}
                          type="button"
                          title={`${node.id} (${node.type} · ${node.status})`}
                          className={`dep-node-card ${isSelected ? 'is-selected' : ''} ${
                            isHighlighted ? 'is-highlighted' : ''
                          } ${isDimmed ? 'is-dimmed' : ''}`}
                          onMouseEnter={() => setHoveredId(node.id)}
                          onMouseLeave={() => setHoveredId(null)}
                          onClick={() =>
                            setSelectedNodeId((prev) => (prev === node.id ? null : node.id))
                          }
                        >
                          <div className="dep-node-card__title">{node.label}</div>
                          <div className="dep-node-card__meta">
                            <span
                              className="dep-type-dot"
                              style={{ width: 6, height: 6, backgroundColor: dotColor }}
                            />
                            <span>{node.type}</span>
                            <span>·</span>
                            <span>{getNodeScopeLabel(node)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Node Inspector Details */}
      {selectedNode && (
        <section className="dep-graph-details">
          <div className="wp-card-header" style={{ marginBottom: 10 }}>
            <div>
              <h3 className="wp-card-title wp-mono">{selectedNode.id}</h3>
              <p className="wp-card-subtitle">
                Level {nodeLevelMap.get(selectedNode.id) ?? 0} · {selectedNode.type}
                {orderIndexMap.has(selectedNode.id)
                  ? ` · Execution order #${orderIndexMap.get(selectedNode.id)}`
                  : ''}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <StatusPill variant={getMigrationStatusVariant(selectedNode.status)} dot>
                {selectedNode.status}
              </StatusPill>
              <button
                type="button"
                className="wp-btn wp-btn--secondary wp-btn--sm"
                onClick={() => setSelectedNodeId(null)}
              >
                Close
              </button>
            </div>
          </div>

          <div className="wp-grid-2" style={{ fontSize: '0.8125rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', marginBottom: 6 }}>
                DEPENDS ON ({(prerequisitesOf.get(selectedNode.id) || []).length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(prerequisitesOf.get(selectedNode.id) || []).length === 0 ? (
                  <span style={{ color: 'var(--color-text-muted)' }}>None (root object)</span>
                ) : (
                  (prerequisitesOf.get(selectedNode.id) || []).map((p, idx) => (
                    <button
                      key={`${p.id}-${idx}`}
                      type="button"
                      className="wp-filter-pill"
                      style={{ height: 26, fontSize: '0.74rem' }}
                      onClick={() => setSelectedNodeId(p.id)}
                    >
                      <span className="wp-mono">{p.id.split('.').pop()}</span>
                      <span style={{ opacity: 0.65 }}>{p.relationship}</span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', marginBottom: 6 }}>
                NEEDED BY ({(dependentsOf.get(selectedNode.id) || []).length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(dependentsOf.get(selectedNode.id) || []).length === 0 ? (
                  <span style={{ color: 'var(--color-text-muted)' }}>None (leaf object)</span>
                ) : (
                  (dependentsOf.get(selectedNode.id) || []).map((d, idx) => (
                    <button
                      key={`${d.id}-${idx}`}
                      type="button"
                      className="wp-filter-pill"
                      style={{ height: 26, fontSize: '0.74rem' }}
                      onClick={() => setSelectedNodeId(d.id)}
                    >
                      <span className="wp-mono">{d.id.split('.').pop()}</span>
                      <span style={{ opacity: 0.65 }}>{d.relationship}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {selectedNode.target_fqn && (
            <div style={{ marginTop: 12, fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
              Target FQN: <span className="wp-mono" style={{ color: 'var(--color-text-primary)' }}>{selectedNode.target_fqn}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
