import { detectSensitiveColumns } from "@querypilot/security";
import type { DialectId, SchemaTable } from "@querypilot/shared";

import type { SchemaSlice } from "./types.js";

/**
 * Trims a full schema down to the minimum needed to answer a question, and
 * excludes sensitive columns by default (docs/THREAT_MODEL.md T7/T8). This
 * is what actually gets serialized into an LLM prompt — row data is never
 * part of this type (see SchemaSlice), so there is nothing here to leak.
 *
 * Relevance selection: keyword/FTS-style matching over table+column names
 * against the question text, per docs/ARCHITECTURE.md §6 ("start with a
 * deterministic keyword/FTS-style match ... rather than a vector DB
 * dependency"). Tables referenced via a foreign key from a relevant table
 * are also included, so joins remain possible.
 */
export function retrieveRelevantSchema(
  question: string,
  allTables: readonly SchemaTable[],
  dialect: DialectId,
  options: {
    approvedSensitiveColumns?: Set<string>;
    maxTables?: number;
    priorEntity?: string | null;
  } = {}
): SchemaSlice {
  const lower = question.toLowerCase();
  const approved = options.approvedSensitiveColumns ?? new Set<string>();
  const maxTables = options.maxTables ?? 6;

  const directlyRelevant = allTables.filter(
    (t) =>
      lower.includes(t.name.toLowerCase()) ||
      t.columns.some((c) => lower.includes(c.name.toLowerCase()))
  );

  const relevantNames = new Set(directlyRelevant.map((t) => t.name));

  // Follow-up support: always include the prior turn's entity table (and
  // its FK-linked tables below) even if this question's text alone
  // wouldn't have matched it, so buildSemanticIr's follow-up fallback has
  // a table to resolve against.
  if (options.priorEntity) {
    const priorTable = allTables.find(
      (t) => t.name.toLowerCase() === options.priorEntity!.toLowerCase()
    );
    if (priorTable) relevantNames.add(priorTable.name);
  }

  // Pull in FK-linked tables so joins remain expressible, up to maxTables.
  for (const table of allTables.filter((t) => relevantNames.has(t.name))) {
    for (const fk of table.foreignKeys) {
      if (relevantNames.size >= maxTables) break;
      relevantNames.add(fk.referencesTable);
    }
  }

  // If nothing matched at all (e.g. a vague question), fall back to the
  // full schema up to the cap rather than sending nothing — an empty
  // slice would make grounding impossible for every request.
  const selected =
    relevantNames.size > 0
      ? allTables.filter((t) => relevantNames.has(t.name))
      : allTables.slice(0, maxTables);

  const excludedSensitiveColumns: Array<{ table: string; column: string }> = [];

  const tables = selected.slice(0, maxTables).map((table) => {
    const sensitiveNames = new Set(detectSensitiveColumns(table.columns.map((c) => c.name)));
    const columns = table.columns.filter((c) => {
      const key = `${table.name}.${c.name}`;
      const isSensitive = c.sensitive || sensitiveNames.has(c.name);
      if (isSensitive && !approved.has(key)) {
        excludedSensitiveColumns.push({ table: table.name, column: c.name });
        return false;
      }
      return true;
    });

    return {
      name: table.name,
      columns: columns.map((c) => ({
        name: c.name,
        type: c.type,
        nullable: c.nullable,
        primaryKey: c.primaryKey
      })),
      foreignKeys: table.foreignKeys
    };
  });

  return { dialect, tables, excludedSensitiveColumns };
}
