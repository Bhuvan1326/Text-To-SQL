import { randomUUID } from "node:crypto";

import type {
  DialectId,
  GeneratedQueryResult,
  LanguageCode,
  SchemaTable,
  SemanticIR
} from "@querypilot/shared";

import type { LLMProvider } from "./llm-provider.js";
import { retrieveRelevantSchema } from "./schema-retriever.js";

/**
 * Orchestrates: schema retrieval (trim + redact) -> provider.generate() ->
 * structured GeneratedQueryResult. Deliberately does NOT call the
 * sql-engine validator — that is the API route's responsibility, keeping
 * this package network-free and fast to unit test (see
 * docs/PHASE_3_QUERY_ENGINE_PROGRESS.md decision #3). The `safety` field
 * on the returned result is always null here; the API route fills it in
 * after calling /internal/sql/validate.
 */
export interface GenerateQueryOptions {
  question: string;
  inputLanguage: LanguageCode;
  outputLanguage: LanguageCode;
  dialect: DialectId;
  schema: readonly SchemaTable[];
  provider: LLMProvider;
  priorIr?: SemanticIR | null;
  approvedSensitiveColumns?: Set<string>;
}

export interface GenerateQueryOutcome {
  result: GeneratedQueryResult;
  /** The semantic IR the provider used, if generation succeeded — needed by callers (the API's follow-up route) to seed the next turn's context. Not part of GeneratedQueryResult itself since that type is the wire contract, not an internal artifact. */
  ir: SemanticIR | null;
}

export async function generateQuery(options: GenerateQueryOptions): Promise<GenerateQueryOutcome> {
  const schemaSlice = retrieveRelevantSchema(options.question, options.schema, options.dialect, {
    approvedSensitiveColumns: options.approvedSensitiveColumns,
    priorEntity: options.priorIr?.entity ?? null
  });

  const response = await options.provider.generate({
    question: options.question,
    inputLanguage: options.inputLanguage,
    outputLanguage: options.outputLanguage,
    dialect: options.dialect,
    schema: schemaSlice,
    priorIr: options.priorIr ?? null
  });

  const queryLanguage = options.dialect === "mongodb" ? "mongodb_pipeline" : "sql";

  const result: GeneratedQueryResult = {
    queryId: randomUUID(),
    status: response.status,
    dialect: response.dialect,
    queryType: response.queryType,
    queryLanguage: response.status === "success" ? queryLanguage : null,
    query: response.query,
    formattedQuery: response.query, // formatting is applied by the API route via /internal/sql/format
    explanation: response.explanation,
    tablesUsed: response.tablesUsed,
    columnsUsed: response.columnsUsed,
    assumptions: response.assumptions,
    needsClarification: response.needsClarification,
    clarificationQuestion: response.clarificationQuestion,
    confidence: response.confidence,
    warnings: response.warnings,
    safety: null
  };

  return { result, ir: response.ir };
}
