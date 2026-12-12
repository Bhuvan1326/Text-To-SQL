import type { DialectId, LanguageCode, SemanticIR } from "@text-to-sql/shared";

export interface SchemaSlice {
  dialect: DialectId;
  tables: Array<{
    name: string;
    columns: Array<{ name: string; type: string; nullable: boolean; primaryKey: boolean }>;
    foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
  }>;
  excludedSensitiveColumns: Array<{ table: string; column: string }>;
}

export interface GenerationRequest {
  question: string;
  inputLanguage: LanguageCode;
  outputLanguage: LanguageCode;
  dialect: DialectId;
  schema: SchemaSlice;
  priorIr?: SemanticIR | null;
  planHint?: SemanticIR | null;
  correctionContext?: string[];
}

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
