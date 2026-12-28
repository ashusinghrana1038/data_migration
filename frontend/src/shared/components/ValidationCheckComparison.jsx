import { useMemo, useState } from 'react';
import {
  LuCheck,
  LuCircleCheck,
  LuCircleX,
  LuColumns3,
  LuHash,
  LuShieldCheck,
  LuSigma,
} from 'react-icons/lu';
import {
  formatScalar,
  getCheckMeta,
  isNestedObjectMap,
  isPlainObject,
  parseStructuredValue,
} from '../../utils/validationComparison';
import { StatusPill } from './StatusPill';
import './ValidationCheckComparison.css';

const CHECK_ICONS = {
  row_count: LuHash,
  schema: LuColumns3,
  null_count: LuShieldCheck,
  aggregate: LuSigma,
};

export function CheckTypeIcon({ checkType, size = 14 }) {
  const Icon = CHECK_ICONS[(checkType || '').toLowerCase()] || LuCheck;
  return <Icon size={size} aria-hidden="true" />;
}

export function ValidationCheckComparison({
  check,
  defaultShowAllCols = false,
  mismatchesOnly = false,
}) {
  const [showAllCols, setShowAllCols] = useState(defaultShowAllCols);
  const checkType = (check?.check_type || '').toLowerCase();
  const meta = getCheckMeta(checkType);
  const srcParsed = useMemo(() => parseStructuredValue(check?.source_value), [check?.source_value]);
  const tgtParsed = useMemo(() => parseStructuredValue(check?.target_value), [check?.target_value]);
  const passed = (check?.status || '').toUpperCase() === 'PASS';

  const nestedMetrics = isNestedObjectMap(srcParsed, tgtParsed);

  if (nestedMetrics) {
    const allCols = Array.from(
      new Set([
        ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
        ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
      ]),
    );

    const colsWithStatus = allCols
      .map((col) => {
        const sObj = isPlainObject(srcParsed?.[col]) ? srcParsed[col] : {};
        const tObj = isPlainObject(tgtParsed?.[col]) ? tgtParsed[col] : {};
        const metricKeys = Array.from(new Set([...Object.keys(sObj), ...Object.keys(tObj)]));
        const colHasDiff = metricKeys.some((k) => String(sObj[k] ?? '') !== String(tObj[k] ?? ''));
        return { col, sObj, tObj, metricKeys, colHasDiff };
      })
      .sort((a, b) => Number(b.colHasDiff) - Number(a.colHasDiff) || a.col.localeCompare(b.col));

    const filteredCols = mismatchesOnly
      ? colsWithStatus.filter((c) => c.colHasDiff)
      : colsWithStatus;

    if (filteredCols.length === 0) {
      return (
        <div className="val-compare-empty">
          All {allCols.length} column aggregate metrics match between source and target.
        </div>
      );
    }

    return (
      <div className="val-agg-list">
        {filteredCols.map(({ col, sObj, tObj, metricKeys, colHasDiff }) => (
          <div key={col} className={`val-agg-col ${colHasDiff ? 'is-diff' : ''}`}>
            <div className="val-agg-col__name">
              <span>{col}</span>
              {colHasDiff ? (
                <StatusPill variant="error">Mismatch</StatusPill>
              ) : (
                <StatusPill variant="success">Matched</StatusPill>
              )}
            </div>
            <div className="val-agg-metrics">
              {metricKeys.map((k) => {
                const sVal = sObj[k] ?? '—';
                const tVal = tObj[k] ?? '—';
                const diff = String(sVal) !== String(tVal);
                return (
                  <div key={k} className={`val-agg-metric ${diff ? 'is-diff' : ''}`}>
                    <div className="val-agg-metric__key">{k}</div>
                    <div className="val-agg-metric__pair">
                      {diff ? `Src: ${sVal} → Tgt: ${tVal}` : `${sVal}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (isPlainObject(srcParsed) || isPlainObject(tgtParsed)) {
    const allCols = Array.from(
      new Set([
        ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
        ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
      ]),
    ).sort((a, b) => {
      const aDiff = String(srcParsed?.[a] ?? '') !== String(tgtParsed?.[a] ?? '') ? 0 : 1;
      const bDiff = String(srcParsed?.[b] ?? '') !== String(tgtParsed?.[b] ?? '') ? 0 : 1;
      return aDiff - bDiff || a.localeCompare(b);
    });

    const filteredCols = mismatchesOnly
      ? allCols.filter((col) => String(srcParsed?.[col] ?? '') !== String(tgtParsed?.[col] ?? ''))
      : allCols;

    if (filteredCols.length === 0) {
      return (
        <div className="val-compare-empty">
          All {allCols.length} column values match between source and target.
        </div>
      );
    }

    const visibleCols = showAllCols ? filteredCols : filteredCols.slice(0, 6);

    return (
      <div>
        <div className="val-kv-grid">
          {visibleCols.map((col) => {
            const sVal = srcParsed?.[col];
            const tVal = tgtParsed?.[col];
            const diff = String(sVal ?? '') !== String(tVal ?? '');
            return (
              <div key={col} className={`val-kv-item ${diff ? 'is-diff' : ''}`}>
                <div className="val-kv-item__col">
                  <span>{col}</span>
                  {diff ? (
                    <LuCircleX size={13} color="#dc2626" aria-hidden="true" />
                  ) : (
                    <LuCircleCheck size={13} color="#059669" aria-hidden="true" />
                  )}
                </div>
                <div className="val-kv-item__vals">
                  <span>Src: {sVal ?? '—'}</span>
                  <span>Tgt: {tVal ?? '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
        {!defaultShowAllCols && filteredCols.length > 6 && (
          <button
            type="button"
            className="wp-btn wp-btn--ghost wp-btn--sm"
            style={{ marginTop: 8 }}
            onClick={() => setShowAllCols((v) => !v)}
          >
            {showAllCols ? 'Show fewer columns' : `Show all ${filteredCols.length} columns`}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="val-compare-scalar">
      <div className="val-compare-box">
        <div className="val-compare-box__label">Source</div>
        <div className="val-compare-box__val">{formatScalar(srcParsed, meta.unit)}</div>
      </div>
      <span className="val-compare-arrow" aria-hidden="true">
        {passed ? '=' : '≠'}
      </span>
      <div className={`val-compare-box ${!passed ? 'val-compare-box--mismatch' : ''}`}>
        <div className="val-compare-box__label">Target</div>
        <div className="val-compare-box__val">{formatScalar(tgtParsed, meta.unit)}</div>
      </div>
    </div>
  );
}
