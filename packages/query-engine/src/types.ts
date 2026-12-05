import type { DialectId, LanguageCode, SemanticIR } from "@querypilot/shared";

/**
 * The trimmed-down schema payload actually sent to an LLM provider.
 * Deliberately has NO field for row data — this is enforced by the type
 * itself (docs/THREAT_MODEL.md T7): there is no `rows` property anywhere
 * on this shape, so a provider adapter cannot accidentally serialize row
 * contents into a prompt.
 */
export interface SchemaSlice {
  dialect: DialectId;
  tables: Array<{
    name: string;
    columns: Array<{ name: string; type: string; nullable: boolean; primaryKey: boolean }>;
    foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
  }>;
  /** Column names excluded from this slice because they matched a sensitive-name pattern. Shown in the UI, never sent further. */
  excludedSensitiveColumns: Array<{ table: string; column: string }>;
}

export interface GenerationRequest {
  question: string;
  inputLanguage: LanguageCode;
  outputLanguage: LanguageCode;
  dialect: DialectId;
  schema: SchemaSlice;
  /** Present for follow-up requests: the prior semantic IR to seed regeneration from. */
  priorIr?: SemanticIR | null;
}

/**
 * The structured response every LLM provider adapter must return,
 * mirroring the original product spec §7 contract. `queryType` is
 * "MONGODB_PIPELINE" style handling is done via `queryLanguage` on the
 * caller side (packages/shared GeneratedQueryResult), not here — this is
 * the provider's raw output before that wrapping.
 */
export interface ProviderResponse {
  status: "success" | "needs_clarification" | "error";
  dialect: DialectId;
  queryType: "SELECT" | "FIND" | "AGGREGATE" | null;
  query: string | null;
  explanation: string | null;
  tablesUsed: string[];
  columnsUsed: string[];
  assumptions: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
  confidence: number | null;
  warnings: string[];
  ir: SemanticIR | null;
}
