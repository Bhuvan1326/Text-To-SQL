import type { GenerationRequest } from "./types.js";

/**
 * Builds the system + user prompt text a real LLM provider adapter (e.g.
 * Anthropic) would send. Kept as pure data assembly with no network calls,
 * so it's independently unit-testable and so the mock provider can assert
 * against it in tests without needing an adapter.
 *
 * Enforces the generation constraints from the product spec §7:
 *  - only one read-only query
 *  - no invented table/column names (the schema slice IS the allow-list)
 *  - correct selected dialect
 *  - safe result limits
 *  - no destructive operations
 *  - no credentials/secrets (none are ever included in the schema slice)
 *  - ask for clarification when required
 *  - never execute the query itself (the prompt says so explicitly)
 */
export function buildSystemPrompt(request: GenerationRequest): string {
  const tableDescriptions = request.schema.tables
    .map((t) => {
      const cols = t.columns
        .map((c) => `${c.name} (${c.type}${c.primaryKey ? ", primary key" : ""})`)
        .join(", ");
      const fks = t.foreignKeys
        .map((fk) => `${fk.column} -> ${fk.referencesTable}.${fk.referencesColumn}`)
        .join(", ");
      return `- ${t.name}: ${cols}${fks ? ` | foreign keys: ${fks}` : ""}`;
    })
    .join("\n");

  const excluded =
    request.schema.excludedSensitiveColumns.length > 0
      ? `\nThe following columns were withheld from you because they look sensitive and are excluded by default: ${request.schema.excludedSensitiveColumns
          .map((e) => `${e.table}.${e.column}`)
          .join(
            ", "
          )}. If the question requires one of these, ask for clarification instead of guessing.`
      : "";

  return [
    `You are QueryPilot's query generation engine. Generate exactly one read-only ${request.dialect} query.`,
    `Rules: use ONLY the tables and columns listed below — never invent identifiers.`,
    `Never generate INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/TRUNCATE or any statement other than a single SELECT.`,
    `Always include a safe row limit. Never include credentials or secrets. You do not execute the query yourself.`,
    `If the request is ambiguous or cannot be answered with the given schema, ask a clarification question instead of guessing.`,
    ``,
    `Schema (dialect: ${request.dialect}):`,
    tableDescriptions,
    excluded,
    ``,
    `Respond ONLY with a single JSON object matching the structured response contract.`
  ].join("\n");
}

export function buildUserPrompt(request: GenerationRequest): string {
  const followUpNote = request.priorIr
    ? `\nThis is a follow-up to a prior question; the previous interpretation was: ${JSON.stringify(request.priorIr)}. Regenerate the complete query from scratch incorporating the new constraint — do not just append text.`
    : "";
  return `Question (${request.inputLanguage}): ${request.question}\nRespond in ${request.outputLanguage} for the explanation text.${followUpNote}`;
}
