import { detectSensitiveColumns, isSensitiveColumnName } from "@text-to-sql/security";
import type { DialectId, SchemaColumn, SchemaTable } from "@text-to-sql/shared";

import { METRIC_SYNONYMS, metricSynonymHit } from "./semantic-ir-builder.js";
import type { SchemaSlice } from "./types.js";

interface SelectionOptions {
  maxTables?: number;
  priorEntity?: string | null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasMetricSynonymHit(table: SchemaTable, lower: string): boolean {
  return table.columns.some((c) => {
    const syns = METRIC_SYNONYMS[c.name.toLowerCase()];
    if (!syns) return false;
    return metricSynonymHit(lower, syns);
  });
}

function selectRelevantTables(
  question: string,
  allTables: readonly SchemaTable[],
  options: SelectionOptions = {}
): SchemaTable[] {
  const lower = question.toLowerCase();
  const maxTables = options.maxTables ?? 6;

  const directlyRelevant = allTables.filter((t) => {
    const name = t.name.toLowerCase();
    const singular = name.endsWith("s") && name.length > 1 ? name.slice(0, -1) : null;
    return (
      lower.includes(name) ||
      (singular !== null && new RegExp(`\\b${escapeRegExp(singular)}\\b`, "i").test(lower)) ||
      t.columns.some((c) => lower.includes(c.name.toLowerCase())) ||
      hasMetricSynonymHit(t, lower)
    );
  });

  const relevantNames = new Set(directlyRelevant.map((t) => t.name));

  if (options.priorEntity) {
    const priorTable = allTables.find(
      (t) => t.name.toLowerCase() === options.priorEntity!.toLowerCase()
    );
    if (priorTable) relevantNames.add(priorTable.name);
  }

  for (const table of allTables.filter((t) => relevantNames.has(t.name))) {
    for (const fk of table.foreignKeys) {
      if (relevantNames.size >= maxTables) break;
      relevantNames.add(fk.referencesTable);
    }
  }

  const selected =
    relevantNames.size > 0
      ? allTables.filter((t) => relevantNames.has(t.name))
      : allTables.slice(0, maxTables);

  return selected.slice(0, maxTables);
}

export function isSensitiveSchemaColumn(column: Pick<SchemaColumn, "name" | "sensitive">): boolean {
  return column.sensitive || isSensitiveColumnName(column.name);
}

export function retrieveGroundingTables(
  question: string,
  allTables: readonly SchemaTable[],
  options: SelectionOptions = {}
): SchemaTable[] {
  return selectRelevantTables(question, allTables, options).map((table) => ({
    ...table,
    columns: table.columns.map((c) => ({
      ...c,
      sensitive: isSensitiveSchemaColumn(c)
    }))
  }));
}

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
  const approved = options.approvedSensitiveColumns ?? new Set<string>();

  const selected = selectRelevantTables(question, allTables, {
    maxTables: options.maxTables,
    priorEntity: options.priorEntity
  });

  const excludedSensitiveColumns: Array<{ table: string; column: string }> = [];

  const tables = selected.map((table) => {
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
