export const CHECK_META = {
  row_count: { label: 'Row Count', unit: 'rows' },
  schema: { label: 'Schema Columns', unit: 'columns' },
  null_count: { label: 'Null Count Audit' },
  aggregate: { label: 'Aggregate Metrics' },
};

export function getCheckMeta(checkType) {
  const key = (checkType || '').toLowerCase();
  return (
    CHECK_META[key] || {
      label: (checkType || 'Check').replace(/_/g, ' '),
    }
  );
}

/**
 * Safely parses JSON or Python-style dict/list strings (single quotes, None, True, False).
 */
export function parseStructuredValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;

  const text = String(raw).trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    // Fall through to Python literal normalization
  }

  let out = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      out += ch;
      escaped = true;
      continue;
    }

    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      out += '"';
      continue;
    }

    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      out += ch;
      continue;
    }

    if (inSingle && ch === '"') {
      out += '\\"';
      continue;
    }

    if (!inSingle && !inDouble) {
      if (
        text.startsWith('None', i) &&
        !/[A-Za-z0-9_]/.test(text[i - 1] || '') &&
        !/[A-Za-z0-9_]/.test(text[i + 4] || '')
      ) {
        out += 'null';
        i += 3;
        continue;
      }
      if (
        text.startsWith('True', i) &&
        !/[A-Za-z0-9_]/.test(text[i - 1] || '') &&
        !/[A-Za-z0-9_]/.test(text[i + 4] || '')
      ) {
        out += 'true';
        i += 3;
        continue;
      }
      if (
        text.startsWith('False', i) &&
        !/[A-Za-z0-9_]/.test(text[i - 1] || '') &&
        !/[A-Za-z0-9_]/.test(text[i + 5] || '')
      ) {
        out += 'false';
        i += 4;
        continue;
      }
    }

    out += ch;
  }

  try {
    return JSON.parse(out);
  } catch {
    return text;
  }
}

export function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function isNestedObjectMap(srcParsed, tgtParsed) {
  return (
    (isPlainObject(srcParsed) && Object.values(srcParsed).some((v) => isPlainObject(v))) ||
    (isPlainObject(tgtParsed) && Object.values(tgtParsed).some((v) => isPlainObject(v)))
  );
}

export function formatScalar(val, unit) {
  if (val === null || val === undefined || val === '') return 'Missing / N/A';
  if (typeof val === 'number' || (/^-?\d+(\.\d+)?$/.test(String(val)) && unit)) {
    const num = Number(val);
    const formatted = Number.isFinite(num) ? num.toLocaleString() : String(val);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  return String(val);
}

export function formatPrettyValue(raw) {
  if (raw === null || raw === undefined || raw === '') return 'null';
  const parsed = parseStructuredValue(raw);
  if (typeof parsed === 'object') {
    return JSON.stringify(parsed, null, 2);
  }
  return String(raw);
}

function summarizeNestedMetrics(srcParsed, tgtParsed) {
  const cols = Array.from(
    new Set([
      ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
      ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
    ]),
  );

  const diffs = [];
  const diffCols = new Set();

  cols.forEach((col) => {
    const sObj = isPlainObject(srcParsed?.[col]) ? srcParsed[col] : {};
    const tObj = isPlainObject(tgtParsed?.[col]) ? tgtParsed[col] : {};
    const metricKeys = Array.from(new Set([...Object.keys(sObj), ...Object.keys(tObj)]));
    metricKeys.forEach((k) => {
      const sVal = sObj[k];
      const tVal = tObj[k];
      if (String(sVal ?? '') !== String(tVal ?? '')) {
        diffCols.add(col);
        diffs.push({
          col,
          metric: k,
          srcVal: sVal ?? '—',
          tgtVal: tVal ?? '—',
        });
      }
    });
  });

  return {
    kind: 'nested',
    isStructured: true,
    columnCount: cols.length,
    columns: cols,
    diffCount: diffs.length,
    diffColumnsCount: diffCols.size,
    diffs,
  };
}

function summarizeFlatMap(srcParsed, tgtParsed) {
  const cols = Array.from(
    new Set([
      ...(isPlainObject(srcParsed) ? Object.keys(srcParsed) : []),
      ...(isPlainObject(tgtParsed) ? Object.keys(tgtParsed) : []),
    ]),
  );

  const diffs = [];
  cols.forEach((col) => {
    const sVal = srcParsed?.[col];
    const tVal = tgtParsed?.[col];
    if (String(sVal ?? '') !== String(tVal ?? '')) {
      diffs.push({
        col,
        srcVal: sVal ?? '—',
        tgtVal: tVal ?? '—',
      });
    }
  });

  return {
    kind: 'map',
    isStructured: true,
    columnCount: cols.length,
    columns: cols,
    diffCount: diffs.length,
    diffColumnsCount: diffs.length,
    diffs,
  };
}

/**
 * Produces structured metadata and diff counts for any validation check row.
 */
export function inspectCheckComparison(check) {
  const checkType = (check?.check_type || '').toLowerCase();
  const meta = getCheckMeta(checkType);
  const srcParsed = parseStructuredValue(check?.source_value);
  const tgtParsed = parseStructuredValue(check?.target_value);
  const passed = (check?.status || '').toUpperCase() === 'PASS';
  const hasDetails =
    Boolean(check?.details) &&
    (typeof check.details === 'object' ? Object.keys(check.details).length > 0 : String(check.details).trim().length > 0);

  if (isNestedObjectMap(srcParsed, tgtParsed)) {
    const summary = summarizeNestedMetrics(srcParsed, tgtParsed);
    return {
      ...summary,
      meta,
      srcParsed,
      tgtParsed,
      passed,
      hasDetails,
      isLongScalar: false,
    };
  }

  if (isPlainObject(srcParsed) || isPlainObject(tgtParsed)) {
    const summary = summarizeFlatMap(srcParsed, tgtParsed);
    return {
      ...summary,
      meta,
      srcParsed,
      tgtParsed,
      passed,
      hasDetails,
      isLongScalar: false,
    };
  }

  if (Array.isArray(srcParsed) || Array.isArray(tgtParsed)) {
    const sArr = Array.isArray(srcParsed) ? srcParsed : [];
    const tArr = Array.isArray(tgtParsed) ? tgtParsed : [];
    const diffCount = JSON.stringify(sArr) === JSON.stringify(tArr) ? 0 : 1;
    return {
      kind: 'array',
      isStructured: true,
      columnCount: Math.max(sArr.length, tArr.length),
      columns: [],
      diffCount,
      diffColumnsCount: diffCount,
      diffs: [],
      meta,
      srcParsed,
      tgtParsed,
      passed,
      hasDetails,
      isLongScalar: false,
    };
  }

  const srcText = formatScalar(srcParsed, meta.unit);
  const tgtText = formatScalar(tgtParsed, meta.unit);
  const isLongScalar = srcText.length > 48 || tgtText.length > 48;

  return {
    kind: 'scalar',
    isStructured: false,
    columnCount: 0,
    columns: [],
    diffCount: passed ? 0 : 1,
    diffColumnsCount: passed ? 0 : 1,
    diffs: [],
    meta,
    srcParsed,
    tgtParsed,
    srcText,
    tgtText,
    passed,
    hasDetails,
    isLongScalar,
  };
}
