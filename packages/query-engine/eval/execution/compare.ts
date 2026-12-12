import type { ExecuteReadOnlyResult } from "@querypilot/database-adapters";

export interface ExpectedColumn {
  name: string;
  aliases?: string[];
  pattern?: RegExp;
}

export interface ExpectedResult {
  columns: Array<string | ExpectedColumn>;
  rows: unknown[][];
  ordered?: boolean;
}

export interface CompareOutcome {
  passed: boolean;
  detail: string;
  columnMap?: Record<string, string>;
}

export interface CompareOptions {
  /**
   * Oracle has no empty string — '' IS NULL. When set, empty strings are
   * normalized to null before comparison (documented engine semantic, not a
   * generation defect).
   */
  emptyStringIsNull?: boolean;
}

function normalizeColumnName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function columnSpec(col: string | ExpectedColumn): ExpectedColumn {
  return typeof col === "string" ? { name: col } : col;
}

function resolveColumns(
  actual: ExecuteReadOnlyResult,
  expected: ExpectedResult
): { map: Record<string, string>; missing: string[] } {
  const actualNames = actual.columns.map((c) => c.name);
  const actualNorm = actualNames.map(normalizeColumnName);
  const map: Record<string, string> = {};
  const missing: string[] = [];

  for (const raw of expected.columns) {
    const spec = columnSpec(raw);
    const wantNorm = normalizeColumnName(spec.name);
    const aliasesNorm = (spec.aliases ?? []).map(normalizeColumnName);

    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < actualNames.length; i++) {
      const a = actualNorm[i]!;
      let score = 0;
      if (actualNames[i] === spec.name) score = 2000;
      else if (spec.aliases?.includes(actualNames[i]!)) score = 1900;
      else if (a === wantNorm || aliasesNorm.includes(a)) score = 1000;
      else if (spec.pattern?.test(actualNames[i]!)) score = 900;
      else if (a.length > 0 && (a.includes(wantNorm) || wantNorm.includes(a))) {
        score = 500 - Math.abs(a.length - wantNorm.length);
      } else {
        for (const al of aliasesNorm) {
          if (a.includes(al) || al.includes(a)) {
            score = Math.max(score, 400 - Math.abs(a.length - al.length));
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0 && bestScore >= 400) {
      map[spec.name] = actualNames[bestIdx]!;
    } else {
      missing.push(spec.name);
    }
  }
  return { map, missing };
}

function isNumericLike(v: unknown): boolean {
  if (typeof v === "number") return true;
  if (typeof v === "bigint") return true;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) {
    return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim());
  }
  return false;
}

function normalizeCell(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    const hh = value.getHours();
    const mm = value.getMinutes();
    const ss = value.getSeconds();
    const ms = value.getMilliseconds();
    const datePart = `${y}-${m}-${d}`;
    if (hh === 0 && mm === 0 && ss === 0 && ms === 0) return datePart;
    return `${datePart}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  }
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const t = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t;
    if (isNumericLike(t)) return Number(t);
    return t;
  }
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return Buffer.from(value as Uint8Array).toString("hex");
  }
  if (typeof value === "object") {
    return JSON.stringify(value, Object.keys(value as object).sort());
  }
  return String(value);
}

function cellsEqual(a: unknown, b: unknown, emptyStringIsNull = false): boolean {
  let na = normalizeCell(a);
  let nb = normalizeCell(b);
  if (emptyStringIsNull) {
    if (na === "") na = null;
    if (nb === "") nb = null;
  }
  if (na === null || nb === null) return na === nb;
  if (isNumericLike(na) && isNumericLike(nb)) {
    const fa = Number(na);
    const fb = Number(nb);
    const tol = Math.max(0.005, Math.abs(fb) * 1e-9);
    return Math.abs(fa - fb) <= tol;
  }
  return na === nb;
}

function serializeRow(cells: unknown[]): string {
  return JSON.stringify(
    cells.map((c) => {
      const n = normalizeCell(c);
      return typeof n === "number" ? Math.round(n * 1e6) / 1e6 : n;
    })
  );
}

export function compareResults(
  actual: ExecuteReadOnlyResult,
  expected: ExpectedResult,
  opts: CompareOptions = {}
): CompareOutcome {
  const { map, missing } = resolveColumns(actual, expected);
  if (missing.length > 0) {
    return {
      passed: false,
      detail: `expected columns not found in result: ${missing.join(", ")} (actual: ${actual.columns
        .map((c) => c.name)
        .join(", ")})`
    };
  }

  const colIndex = new Map<string, number>();
  for (const [canon, actualName] of Object.entries(map)) {
    const idx = actual.columns.findIndex((c) => c.name === actualName);
    colIndex.set(canon, idx);
  }
  const canonOrder = expected.columns.map((c) => columnSpec(c).name);

  const actualRows = actual.rows.map((row) => canonOrder.map((canon) => row[colIndex.get(canon)!]));
  const expectedRows = expected.rows;

  if (actualRows.length !== expectedRows.length) {
    return {
      passed: false,
      detail: `row count ${actualRows.length} != expected ${expectedRows.length}${actual.truncated ? " (result truncated)" : ""}`,
      columnMap: map
    };
  }

  if (expected.ordered) {
    for (let i = 0; i < expectedRows.length; i++) {
      const a = actualRows[i]!;
      const e = expectedRows[i]!;
      for (let j = 0; j < canonOrder.length; j++) {
        if (!cellsEqual(a[j], e[j], opts.emptyStringIsNull)) {
          return {
            passed: false,
            detail: `row ${i + 1} col '${canonOrder[j]}': got ${JSON.stringify(normalizeCell(a[j]))}, expected ${JSON.stringify(normalizeCell(e[j]))}`,
            columnMap: map
          };
        }
      }
    }
    return { passed: true, detail: "ordered rows match", columnMap: map };
  }

  const actualSer = actualRows.map(serializeRow).sort();
  const expectedSer = expectedRows.map((r) => serializeRow(r)).sort();
  let exactMismatch = -1;
  for (let i = 0; i < actualSer.length; i++) {
    if (actualSer[i] !== expectedSer[i]) {
      exactMismatch = i;
      break;
    }
  }
  if (exactMismatch === -1) {
    return { passed: true, detail: `${actualRows.length} rows match (unordered)`, columnMap: map };
  }

  // Serialized equality is exact — float columns legitimately differ by
  // representation noise (e.g. 84.114285 vs 84.114286). Fall back to the same
  // tolerant cell comparison the ordered path uses, applied as multiset
  // matching so row order does not matter.
  const emptyNull = opts.emptyStringIsNull === true;
  const used = new Array<boolean>(actualRows.length).fill(false);
  let firstUnmatched: unknown[] | null = null;
  for (const e of expectedRows) {
    let found = -1;
    for (let i = 0; i < actualRows.length; i++) {
      if (used[i]) continue;
      const a = actualRows[i]!;
      let ok = true;
      for (let j = 0; j < canonOrder.length; j++) {
        if (!cellsEqual(a[j], e[j], emptyNull)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        found = i;
        break;
      }
    }
    if (found < 0) {
      firstUnmatched = e;
      break;
    }
    used[found] = true;
  }
  if (firstUnmatched === null) {
    return {
      passed: true,
      detail: `${actualRows.length} rows match (unordered, tolerance-applied)`,
      columnMap: map
    };
  }
  return {
    passed: false,
    detail: `row multiset mismatch at sorted position ${exactMismatch + 1}: got ${actualSer[exactMismatch]}, expected ${expectedSer[exactMismatch]}`,
    columnMap: map
  };
}
