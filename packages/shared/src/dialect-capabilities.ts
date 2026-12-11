import type { DialectId } from "./types/index.js";

export type SetOp = "UNION" | "INTERSECT" | "EXCEPT";

export type SetOpSupport = "supported" | "unsupported" | "versioned";

export interface DialectSetOps {
  union: SetOpSupport;
  intersect: SetOpSupport;
  except: SetOpSupport;
  exceptKeyword: "EXCEPT" | "MINUS";
  versionFloor?: string;
}

export type PaginationStyle = "limit_offset" | "top" | "offset_fetch" | "fetch_first" | "none";

export interface DialectCapabilities {
  dialect: DialectId;
  queryLanguage: "sql" | "mongodb_pipeline";
  setOps: DialectSetOps;
  windowFunctions: boolean;
  ctes: boolean;
  caseExpressions: boolean;
  subqueries: { exists: boolean; scalar: boolean; in: boolean };
  pagination: PaginationStyle;
  paginationRequiresOrderBy: boolean;
  ilike: boolean;
  identifierQuote: '"' | "`" | null;
  notes: string[];
}

const SQL_BASE = {
  windowFunctions: true,
  ctes: true,
  caseExpressions: true,
  subqueries: { exists: true, scalar: true, in: true },
  paginationRequiresOrderBy: false
} as const;

export const DIALECT_CAPABILITIES: Record<DialectId, DialectCapabilities> = {
  sqlite: {
    dialect: "sqlite",
    queryLanguage: "sql",
    setOps: {
      union: "supported",
      intersect: "supported",
      except: "supported",
      exceptKeyword: "EXCEPT"
    },
    ...SQL_BASE,
    pagination: "limit_offset",
    ilike: false,
    identifierQuote: null,
    notes: [
      "Window functions and CTEs require SQLite >= 3.25 / 3.8.3 (bundled node:sqlite is newer).",
      "RIGHT/FULL JOIN require SQLite >= 3.39.",
      "No ILIKE keyword; LIKE is case-insensitive for ASCII only."
    ]
  },
  postgresql: {
    dialect: "postgresql",
    queryLanguage: "sql",
    setOps: {
      union: "supported",
      intersect: "supported",
      except: "supported",
      exceptKeyword: "EXCEPT"
    },
    ...SQL_BASE,
    pagination: "limit_offset",
    ilike: true,
    identifierQuote: '"',
    notes: [
      "NULL sorts largest by default — engine emits portable (expr IS NULL) keys.",
      "FETCH FIRST requires PostgreSQL >= 13; engine uses LIMIT/OFFSET instead."
    ]
  },
  mysql: {
    dialect: "mysql",
    queryLanguage: "sql",
    setOps: {
      union: "supported",
      intersect: "versioned",
      except: "versioned",
      exceptKeyword: "EXCEPT",
      versionFloor: "MySQL >= 8.0.31"
    },
    ...SQL_BASE,
    pagination: "limit_offset",
    ilike: false,
    identifierQuote: "`",
    notes: [
      "INTERSECT/EXCEPT require MySQL >= 8.0.31 (TABLE/VALUES set operations).",
      "Window functions require MySQL >= 8.0; CTEs >= 8.0.",
      "FULL OUTER JOIN requires MySQL >= 8.0.13; RIGHT JOIN is older.",
      "No ILIKE; LIKE case sensitivity follows column collation."
    ]
  },
  oracle: {
    dialect: "oracle",
    queryLanguage: "sql",
    setOps: {
      union: "supported",
      intersect: "supported",
      except: "supported",
      exceptKeyword: "MINUS",
      versionFloor: "Oracle (all supported versions)"
    },
    ...SQL_BASE,
    pagination: "fetch_first",
    ilike: false,
    identifierQuote: null,
    notes: [
      "EXCEPT is spelled MINUS; engine maps the keyword at emission time.",
      "FETCH FIRST/OFFSET requires Oracle 12c+; engine relies on it.",
      "Unquoted identifiers fold to UPPERCASE — quoted-lowercase schemas need care.",
      "Date literals emitted as DATE 'YYYY-MM-DD'."
    ]
  },
  mssql: {
    dialect: "mssql",
    queryLanguage: "sql",
    setOps: {
      union: "supported",
      intersect: "supported",
      except: "supported",
      exceptKeyword: "EXCEPT"
    },
    ...SQL_BASE,
    pagination: "top",
    paginationRequiresOrderBy: true,
    ilike: false,
    identifierQuote: null,
    notes: [
      "TOP n when no offset; OFFSET/FETCH (requires ORDER BY) when paginating.",
      "Engine emits ORDER BY (SELECT NULL) to satisfy the ORDER BY requirement.",
      "No ILIKE; LIKE case sensitivity follows column collation."
    ]
  },
  mongodb: {
    dialect: "mongodb",
    queryLanguage: "mongodb_pipeline",
    setOps: {
      union: "unsupported",
      intersect: "unsupported",
      except: "unsupported",
      exceptKeyword: "EXCEPT"
    },
    windowFunctions: false,
    ctes: false,
    caseExpressions: false,
    subqueries: { exists: false, scalar: false, in: false },
    pagination: "none",
    paginationRequiresOrderBy: false,
    ilike: false,
    identifierQuote: null,
    notes: [
      "Document store: find/aggregate pipeline only. Set ops, windows, CASE and SQL subqueries are not expressible; engine warns and omits them."
    ]
  }
};

export function dialectCapabilities(dialect: DialectId): DialectCapabilities {
  return DIALECT_CAPABILITIES[dialect];
}

export function setOpKeyword(op: SetOp, dialect: DialectId): string {
  if (op === "EXCEPT" && dialect === "oracle") return "MINUS";
  return op;
}

export function setOpEmittable(op: SetOp, dialect: DialectId): boolean {
  const caps = DIALECT_CAPABILITIES[dialect].setOps;
  const support = caps[op.toLowerCase() as "union" | "intersect" | "except"];
  return support !== "unsupported";
}

export function setOpVersionNote(op: SetOp, dialect: DialectId): string | null {
  const caps = DIALECT_CAPABILITIES[dialect].setOps;
  const support = caps[op.toLowerCase() as "union" | "intersect" | "except"];
  if (support !== "versioned" || !caps.versionFloor) return null;
  return `Set operation ${op} requires ${caps.versionFloor}; verify the server version before executing.`;
}
