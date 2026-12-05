import { AppError, ErrorCode, type ErrorCodeValue } from "./errors.js";

export interface SqlEngineValidateRequest {
  sql: string;
  dialect: string;
  authorizedTables: string[];
  maxRowLimit: number;
}

export interface SqlEngineValidateResponse {
  validated: boolean;
  read_only: boolean;
  issues: string[];
  unauthorized_identifiers: string[];
  tables_used: string[];
  columns_used: string[];
  normalized_query: string | null;
}

export interface SqlEngineFormatResponse {
  formatted: string;
}

export interface SqlEngineParseDdlResponse {
  tables: Array<{
    name: string;
    columns: Array<{ name: string; type: string; nullable: boolean; primary_key: boolean }>;
    foreign_keys: Array<{ column: string; references_table: string; references_column: string }>;
  }>;
  warnings: string[];
}

/**
 * Thin, typed wrapper around the sql-engine's internal HTTP API. This is
 * the ONLY way apps/api talks to sql-engine — no route ever builds or
 * validates SQL itself (docs/ARCHITECTURE.md §2, §5). Network failures are
 * translated to AppError so callers get the standard error envelope
 * rather than a raw fetch exception.
 */
export class SqlEngineClient {
  constructor(private readonly baseUrl: string) {}

  async validate(req: SqlEngineValidateRequest): Promise<SqlEngineValidateResponse> {
    return this.post<SqlEngineValidateResponse>(
      "/internal/sql/validate",
      {
        sql: req.sql,
        dialect: mapDialectForSqlglot(req.dialect),
        authorized_tables: req.authorizedTables,
        max_row_limit: req.maxRowLimit
      },
      ErrorCode.UNSAFE_QUERY
    );
  }

  async format(sql: string, dialect: string): Promise<SqlEngineFormatResponse> {
    return this.post<SqlEngineFormatResponse>(
      "/internal/sql/format",
      { sql, dialect: mapDialectForSqlglot(dialect) },
      ErrorCode.VALIDATION_ERROR
    );
  }

  async parseDdl(ddl: string, dialect: string): Promise<SqlEngineParseDdlResponse> {
    return this.post<SqlEngineParseDdlResponse>(
      "/internal/sql/parse-ddl",
      { ddl, dialect: mapDialectForSqlglot(dialect) },
      ErrorCode.VALIDATION_ERROR
    );
  }

  private async post<T>(
    path: string,
    body: unknown,
    malformedInputCode: ErrorCodeValue
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      throw new AppError(
        ErrorCode.PROVIDER_UNAVAILABLE,
        "The SQL validation service is currently unreachable."
      );
    }

    if (!response.ok) {
      // sql-engine returns 422 for malformed input it can articulate;
      // anything else is treated as an internal failure. Never forward
      // the raw upstream body to the client.
      if (response.status === 422) {
        const detail = (await safeJson(response)) as { detail?: string } | null;
        throw new AppError(
          malformedInputCode,
          detail?.detail ?? "The request could not be processed."
        );
      }
      throw new AppError(
        ErrorCode.PROVIDER_UNAVAILABLE,
        "The SQL validation service returned an unexpected error."
      );
    }

    return (await response.json()) as T;
  }
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Maps our DialectId values to the dialect names SQLGlot expects (mostly identical; a couple differ). */
function mapDialectForSqlglot(dialect: string): string {
  const map: Record<string, string> = {
    postgresql: "postgres",
    mssql: "tsql"
  };
  return map[dialect] ?? dialect;
}
