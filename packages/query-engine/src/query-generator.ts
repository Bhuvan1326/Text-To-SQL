import { randomUUID } from "node:crypto";

import type {
  DialectId,
  GeneratedQueryResult,
  LanguageCode,
  SchemaColumn,
  SchemaTable,
  SemanticIR,
  SensitiveColumnDependency
} from "@querypilot/shared";

import type { LLMProvider } from "./llm-provider.js";
import {
  isSensitiveSchemaColumn,
  retrieveGroundingTables,
  retrieveRelevantSchema
} from "./schema-retriever.js";
import {
  buildSchemaFreeIr,
  buildSemanticIr,
  detectAmbiguousMetricColumns
} from "./semantic-ir-builder.js";
import type { SchemaSlice } from "./types.js";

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
  ir: SemanticIR | null;
  pendingSensitiveApprovals: SensitiveColumnDependency[];
}

export async function generateQuery(options: GenerateQueryOptions): Promise<GenerateQueryOutcome> {
  const followUpContext = {
    priorEntity: options.priorIr?.entity ?? null,
    priorMetric: options.priorIr?.metric ?? null
  };

  if (options.schema.length === 0) {
    return generateSchemaFreeQuery(options, followUpContext);
  }

  const groundingTables = retrieveGroundingTables(options.question, options.schema, {
    priorEntity: followUpContext.priorEntity
  });
  const irResult = buildSemanticIr(
    options.question,
    groundingTables,
    options.dialect,
    followUpContext
  );

  if (irResult.groundingFailed) {
    return {
      result: blockedResult(options, irResult.groundingIssue),
      ir: null,
      pendingSensitiveApprovals: []
    };
  }

  const entityTable =
    groundingTables.find((t) => t.name.toLowerCase() === irResult.ir.entity?.toLowerCase()) ?? null;

  if (entityTable) {
    const ambiguous = detectAmbiguousMetricColumns(
      options.question,
      irResult.ir,
      irResult.selectedColumns,
      entityTable
    );
    if (ambiguous.length > 1) {
      return {
        result: blockedResult(
          options,
          `Multiple columns could match your request (${ambiguous.join(", ")}). Please specify which one you mean.`
        ),
        ir: null,
        pendingSensitiveApprovals: []
      };
    }
  }

  const approved = canonicalizeApprovedColumns(
    options.approvedSensitiveColumns ?? new Set<string>(),
    groundingTables
  );
  const sensitiveDeps = collectSensitiveDependencies(irResult, entityTable);
  const unapprovedDeps = sensitiveDeps.filter((d) => !approved.has(`${d.table}.${d.column}`));

  if (unapprovedDeps.length > 0) {
    return {
      result: approvalRequiredResult(options, unapprovedDeps),
      ir: null,
      pendingSensitiveApprovals: unapprovedDeps
    };
  }

  const neededApproved = new Set(
    sensitiveDeps.map((d) => `${d.table}.${d.column}`).filter((k) => approved.has(k))
  );

  const schemaSlice = retrieveRelevantSchema(options.question, options.schema, options.dialect, {
    approvedSensitiveColumns: neededApproved,
    priorEntity: followUpContext.priorEntity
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
    formattedQuery: response.query,
    explanation: response.explanation,
    tablesUsed: response.tablesUsed,
    columnsUsed: response.columnsUsed,
    assumptions: response.assumptions,
    needsClarification: response.needsClarification,
    clarificationQuestion: response.clarificationQuestion,
    confidence: response.confidence,
    warnings: response.warnings,
    safety: null,
    approvalRequest: null,
    schemaContext: "provided"
  };

  return { result, ir: response.ir, pendingSensitiveApprovals: [] };
}

const NO_SCHEMA_WARNING =
  "No schema provided. The query is generated using inferred table and column names. Replace inferred identifiers with your actual database identifiers before execution.";
const NO_SENSITIVITY_WARNING =
  "No schema was provided, so sensitive-column classification is unavailable. Inferred identifiers carry no sensitivity guarantees.";

async function generateSchemaFreeQuery(
  options: GenerateQueryOptions,
  followUpContext: { priorEntity: string | null; priorMetric: string | null }
): Promise<GenerateQueryOutcome> {
  const sf = buildSchemaFreeIr(options.question, followUpContext);

  if (sf.clarificationQuestion) {
    return {
      result: {
        ...blockedResult(options, sf.clarificationQuestion),
        schemaContext: "none"
      },
      ir: sf.ir,
      pendingSensitiveApprovals: []
    };
  }

  const schemaSlice: SchemaSlice = {
    dialect: options.dialect,
    tables: [],
    excludedSensitiveColumns: []
  };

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
    formattedQuery: response.query,
    explanation: response.explanation,
    tablesUsed: response.tablesUsed,
    columnsUsed: response.columnsUsed,
    assumptions: [...response.assumptions, ...sf.assumptions],
    needsClarification: response.needsClarification,
    clarificationQuestion: response.clarificationQuestion,
    confidence: response.confidence,
    warnings: [...response.warnings, NO_SCHEMA_WARNING, NO_SENSITIVITY_WARNING],
    safety: null,
    approvalRequest: null,
    schemaContext: "none",
    inferredIdentifiers: sf.inferredIdentifiers
  };

  return { result, ir: response.ir ?? sf.ir, pendingSensitiveApprovals: [] };
}

function blockedResult(
  options: GenerateQueryOptions,
  clarificationQuestion: string | null
): GeneratedQueryResult {
  return {
    queryId: randomUUID(),
    status: "needs_clarification",
    dialect: options.dialect,
    queryType: null,
    queryLanguage: null,
    query: null,
    formattedQuery: null,
    explanation: null,
    tablesUsed: [],
    columnsUsed: [],
    assumptions: [],
    needsClarification: true,
    clarificationQuestion,
    confidence: null,
    warnings: [],
    safety: null,
    approvalRequest: null,
    schemaContext: options.schema.length === 0 ? "none" : "provided"
  };
}

function approvalRequiredResult(
  options: GenerateQueryOptions,
  deps: SensitiveColumnDependency[]
): GeneratedQueryResult {
  const byTable = new Map<string, string[]>();
  for (const d of deps) {
    const list = byTable.get(d.table) ?? [];
    list.push(d.column);
    byTable.set(d.table, list);
  }
  const parts = [...byTable.entries()].map(
    ([table, cols]) => `${cols.join(", ")} column${cols.length > 1 ? "s" : ""} on '${table}'`
  );
  const subject = parts.join(" and ");
  const pronoun = deps.length > 1 ? "they are" : "it is";
  const clarificationQuestion =
    `The requested ${subject} ${pronoun} classified as sensitive and excluded from AI context ` +
    `by default. Approve ${deps.length > 1 ? "their" : "its"} use for this query?`;

  return {
    ...blockedResult(options, clarificationQuestion),
    approvalRequest: null
  };
}

function collectSensitiveDependencies(
  irResult: { ir: SemanticIR; selectedColumns: string[] },
  entityTable: SchemaTable | null
): SensitiveColumnDependency[] {
  if (!entityTable || !irResult.ir.entity) return [];

  const refs = new Set<string>();
  const add = (c: string | null | undefined) => {
    if (c) refs.add(c.toLowerCase());
  };
  add(irResult.ir.metric);
  irResult.ir.groupBy.forEach(add);
  irResult.ir.filters.forEach((f) => add(f.column));
  add(irResult.ir.dateRange?.column);
  irResult.selectedColumns.forEach(add);

  const byLowerName = new Map(entityTable.columns.map((c) => [c.name.toLowerCase(), c]));
  const out: SensitiveColumnDependency[] = [];
  for (const ref of refs) {
    const col: SchemaColumn | undefined = byLowerName.get(ref);
    if (!col || !isSensitiveSchemaColumn(col)) continue;
    out.push({
      table: entityTable.name,
      column: col.name,
      type: col.type,
      reason: "Classified as sensitive — excluded from AI context by default."
    });
  }
  return out;
}

function canonicalizeApprovedColumns(
  approved: Set<string>,
  tables: readonly SchemaTable[]
): Set<string> {
  if (approved.size === 0) return approved;
  const lookup = new Map<string, string>();
  for (const t of tables) {
    for (const c of t.columns) {
      lookup.set(`${t.name}.${c.name}`.toLowerCase(), `${t.name}.${c.name}`);
    }
  }
  const out = new Set<string>();
  for (const entry of approved) {
    const canonical = lookup.get(entry.toLowerCase());
    if (canonical) out.add(canonical);
  }
  return out;
}
