import type { DialectId, SchemaTable } from "@querypilot/shared";

export interface ExecuteReadOnlyOptions {
  timeoutMs: number;
  maxRows: number;
}

export interface ExecuteReadOnlyResult {
  columns: Array<{ name: string; type: string }>;
  rows: unknown[][];
  truncated: boolean;
  executionTimeMs: number;
}

/**
 * Every dialect adapter implements this contract. Only adapters that
 * implement `executeReadOnly` are "executable" in the current build (see
 * EXECUTABLE_DIALECTS in @querypilot/shared) — the rest support
 * `extractSchema`/generation only and throw NotImplemented from execute.
 */
export interface DatabaseAdapter {
  readonly dialect: DialectId;

  /** Reads structure only — tables, columns, types, keys, indexes. Never returns row data. */
  extractSchema(source: unknown): Promise<SchemaTable[]>;

  /**
   * Executes an already-validated, read-only query and returns results.
   * Callers MUST have run the query through the sql-engine validator first
   * — this method does not re-validate and assumes it is being handed a
   * safe, authorized query (docs/THREAT_MODEL.md T3).
   */
  executeReadOnly(
    source: unknown,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult>;
}

export class AdapterNotImplementedError extends Error {
  constructor(dialect: DialectId, capability: string) {
    super(
      `${capability} is not yet implemented for dialect '${dialect}' (generation-only in this build).`
    );
    this.name = "AdapterNotImplementedError";
  }
}
