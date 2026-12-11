const TZ_AWARE_DATE_TYPES = new Set([
  "timestamp with time zone",
  "timestamptz",
  "timestamp with local time zone",
  "datetimeoffset"
]);
const LOCAL_TEMPORAL_TYPE = /^(date|datetime2?|smalldatetime|timestamp)/i;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function localTemporalString(d: Date): string {
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const hasTime =
    d.getHours() !== 0 || d.getMinutes() !== 0 || d.getSeconds() !== 0 || d.getMilliseconds() !== 0;
  if (!hasTime) return date;
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return d.getMilliseconds() === 0
    ? `${date}T${time}`
    : `${date}T${time}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

export function normalizeValue(value: unknown, typeHint?: string): unknown {
  if (value === null || value === undefined) return null;

  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (typeof v.toHexString === "function") {
      try {
        return (v.toHexString as () => string)();
      } catch {}
    }
    if (value instanceof Date) {
      const t = typeHint?.toLowerCase();
      if (!t || TZ_AWARE_DATE_TYPES.has(t) || !LOCAL_TEMPORAL_TYPE.test(t)) {
        return value.toISOString();
      }
      return localTemporalString(value);
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) {
      return { $binary: (value as Buffer).toString("base64") };
    }
    if (value instanceof Uint8Array) {
      return { $binary: Buffer.from(value).toString("base64") };
    }
    if (typeof BigInt !== "undefined" && typeof value === "bigint") {
      return normalizeBigInt(value as bigint);
    }
    if ((value as { constructor?: { name?: string } }).constructor?.name === "BigInt") {
      return normalizeBigInt(value as unknown as bigint);
    }
    const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
    if (ctor === "Decimal" || ctor === "Decimal128") {
      return String(value);
    }
    if (Array.isArray(value)) return value.map((v) => normalizeValue(v));
    if (ctor === "Object" || ctor === "Document") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(value as Record<string, unknown>)) {
        out[k] = normalizeValue(val);
      }
      return out;
    }
    return String(value);
  }

  if (typeof value === "bigint") return normalizeBigInt(value);
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

function normalizeBigInt(v: bigint): number | string {
  const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
  const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
  if (v >= MIN_SAFE && v <= MAX_SAFE) return Number(v);
  return v.toString();
}

export function rowsToColumnsAndCells(
  records: Array<Record<string, unknown>>,
  declaredColumns?: Array<{ name: string; type: string }>
): { columns: Array<{ name: string; type: string }>; rows: unknown[][] } {
  const names =
    declaredColumns && declaredColumns.length > 0
      ? declaredColumns.map((c) => c.name)
      : records.length > 0
        ? Object.keys(records[0]!)
        : [];

  const columns = names.map((name) => ({
    name,
    type: declaredColumns?.find((c) => c.name === name)?.type ?? inferColumnType(records, name)
  }));

  const rows = records.map((r) => names.map((n, i) => normalizeValue(r[n], columns[i]?.type)));
  return { columns, rows };
}

function inferColumnType(records: Array<Record<string, unknown>>, name: string): string {
  for (const r of records) {
    const v = r[name];
    if (v === null || v === undefined) continue;
    const n = normalizeValue(v);
    if (typeof n === "number") return Number.isInteger(n) ? "integer" : "real";
    if (typeof n === "bigint") return "integer";
    if (typeof n === "boolean") return "boolean";
    if (typeof n === "object") return "json";
    return "text";
  }
  return "unknown";
}

export function mongoDocumentsToColumnsAndCells(documents: Array<Record<string, unknown>>): {
  columns: Array<{ name: string; type: string }>;
  rows: unknown[][];
} {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const doc of documents) {
    for (const key of Object.keys(doc)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(key);
      }
    }
  }

  const columns = names.map((name) => ({
    name,
    type: inferMongoFieldType(documents, name)
  }));

  const rows = documents.map((doc) =>
    names.map((n) => {
      const v = normalizeValue(doc[n]);
      if (v !== null && typeof v === "object" && !("$binary" in (v as object))) {
        return JSON.stringify(v);
      }
      return v;
    })
  );

  return { columns, rows };
}

export function enforceResultByteCap(
  result: { columns: Array<{ name: string; type: string }>; rows: unknown[][]; truncated: boolean },
  maxResultBytes?: number
): { columns: Array<{ name: string; type: string }>; rows: unknown[][]; truncated: boolean } {
  if (!maxResultBytes || maxResultBytes <= 0) return result;

  const byteSize = (rows: unknown[][]) =>
    Buffer.byteLength(JSON.stringify({ columns: result.columns, rows }), "utf8");

  if (byteSize(result.rows) <= maxResultBytes) return result;

  let lo = 0;
  let hi = result.rows.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (byteSize(result.rows.slice(0, mid)) <= maxResultBytes) lo = mid;
    else hi = mid - 1;
  }
  return { columns: result.columns, rows: result.rows.slice(0, lo), truncated: true };
}

function inferMongoFieldType(documents: Array<Record<string, unknown>>, name: string): string {
  for (const doc of documents) {
    const raw = doc[name];
    if (raw === null || raw === undefined) continue;
    const v = normalizeValue(raw);
    if (typeof v === "number") return Number.isInteger(v) ? "integer" : "real";
    if (typeof v === "boolean") return "boolean";
    if (typeof v === "object") {
      if ("$binary" in (v as object)) return "binary";
      return "json";
    }
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return "date";
    return "text";
  }
  return "unknown";
}
