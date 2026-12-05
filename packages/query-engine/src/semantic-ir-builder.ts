import type { DialectId, SchemaTable, SemanticIR } from "@querypilot/shared";

import { emptyIr } from "./semantic-ir.js";

/**
 * Builds a SemanticIR from a natural-language question, grounded against
 * the actual schema. This is deliberately keyword/pattern-based rather
 * than a full NLU model — it is the deterministic layer the mock provider
 * (and, for real providers, a pre-processing hint) uses to decide entity/
 * metric/limit/etc. It NEVER invents a table or column name that isn't in
 * the provided schema (product spec §8): if it can't confidently ground
 * the entity or metric, it reports `groundingFailed` so the caller can
 * fall back to clarification instead of guessing.
 */

export interface IrBuildResult {
  ir: SemanticIR;
  /** True when the question could not be grounded against the schema (unknown entity/metric). */
  groundingFailed: boolean;
  groundingIssue: string | null;
  /** Free-text column names the question appears to ask for explicitly (e.g. "names of employees"). */
  selectedColumns: string[];
}

// ---------------------------------------------------------------------------
// Language-aware keyword tables. Kept intentionally small and explicit
// rather than trying to be a general translator — every entry here is a
// deliberate, testable mapping.
// ---------------------------------------------------------------------------

const TOP_KEYWORDS = [
  "top",
  "highest",
  "most",
  "largest",
  "maximum",
  "सबसे अधिक",
  "सबसे ज्यादा",
  "अधिक",
  "सर्वाधिक",
  "सर्वात जास्त"
];
const BOTTOM_KEYWORDS = [
  "bottom",
  "lowest",
  "least",
  "smallest",
  "minimum",
  "सबसे कम",
  "कम से कम",
  "सर्वात कमी",
  "सगळ्यात कमी"
];
const AVG_KEYWORDS = ["average", "avg", "mean", "औसत", "सरासरी"];
const COUNT_KEYWORDS = ["how many", "count", "number of", "कितने", "किती"];
const DISTINCT_KEYWORDS = ["distinct", "unique", "अद्वितीय", "वेगळे", "वेगळ्या"];
const GROUP_KEYWORDS = [
  "by department",
  "per department",
  "each department",
  "group by",
  "विभागानुसार",
  "विभागाप्रमाणे",
  "विभाग के अनुसार"
];
const ABOVE_KEYWORDS = [
  "above",
  "over",
  "more than",
  "greater than",
  "से अधिक",
  "से ज्यादा",
  "पेक्षा जास्त",
  "पेक्षा अधिक"
];
const BELOW_KEYWORDS = ["below", "under", "less than", "fewer than", "से कम", "पेक्षा कमी"];

/** Synonym -> canonical concept, used for both entity (table) and metric (column) grounding. */
const ENTITY_SYNONYMS: Record<string, string[]> = {
  employees: [
    "employee",
    "employees",
    "staff",
    "कर्मचारी",
    "कर्मचारियों",
    "कर्मचाऱ्यांची",
    "कर्मचाऱ्यांच्या"
  ],
  departments: ["department", "departments", "विभाग", "विभागातील"],
  orders: ["order", "orders", "sales", "ऑर्डर", "ऑर्डर्स"]
};

const METRIC_SYNONYMS: Record<string, string[]> = {
  salary: ["salary", "salaries", "pay", "वेतन", "पगार"],
  amount: ["amount", "total", "price", "राशि", "रक्कम"],
  name: ["name", "names", "नाम", "नावे", "नावांची"],
  city: ["city", "शहर", "शहरात"],
  hire_date: ["hire date", "hired", "joined", "joining date"],
  order_date: ["order date", "ordered"],
  status: ["status", "स्थिति", "स्थिती"]
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9"
};

function normalizeDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

function containsAny(haystack: string, needles: readonly string[]): string | null {
  const lower = haystack.toLowerCase();
  for (const needle of needles) {
    if (lower.includes(needle.toLowerCase())) return needle;
  }
  return null;
}

function extractNumber(text: string): number | null {
  const normalized = normalizeDigits(text);
  const match = normalized.match(/\d+/);
  return match ? Number.parseInt(match[0], 10) : null;
}

/** Finds schema tables whose name matches one of the synonym groups referenced in the question. Returns all plausible candidates (direct matches first) so the caller can disambiguate using other signals (e.g. which table actually has the mentioned metric). */
function groundEntityCandidates(question: string, tables: readonly SchemaTable[]): string[] {
  const lower = question.toLowerCase();
  const tableNames = new Set(tables.map((t) => t.name.toLowerCase()));
  const candidates: string[] = [];

  // Direct table-name mention (e.g. schema uses non-English/custom names) takes priority.
  for (const name of tableNames) {
    if (lower.includes(name)) candidates.push(name);
  }
  if (candidates.length > 0) return candidates;

  // Synonym-based matches, only accepted if the resulting table actually exists in the schema.
  for (const [canonical, synonyms] of Object.entries(ENTITY_SYNONYMS)) {
    if (containsAny(lower, synonyms) && tableNames.has(canonical)) {
      candidates.push(canonical);
    }
  }
  return candidates;
}

/** Finds a column (within the grounded entity's table, if known) matching a metric synonym. */
function groundMetric(question: string, table: SchemaTable | null): string | null {
  const lower = question.toLowerCase();
  if (!table) return null;
  const columnNames = new Set(table.columns.map((c) => c.name.toLowerCase()));

  for (const name of columnNames) {
    if (lower.includes(name)) return name;
  }

  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (containsAny(lower, synonyms) && columnNames.has(canonical)) {
      return canonical;
    }
  }
  return null;
}

export function buildSemanticIr(
  question: string,
  tables: readonly SchemaTable[],
  _dialect: DialectId,
  followUpContext: { priorEntity?: string | null; priorMetric?: string | null } = {}
): IrBuildResult {
  const ir = emptyIr();
  const lower = question.toLowerCase();
  const isGroupKeyword = containsAny(lower, GROUP_KEYWORDS) !== null;

  let candidates = groundEntityCandidates(question, tables);
  const metricTableCandidates = tables
    .filter((t) => groundMetric(question, t) !== null)
    .map((t) => t.name.toLowerCase());

  // Follow-up support: a refinement question ("Only from the Engineering
  // department.") often re-mentions a *dimension* of the prior entity
  // (e.g. "department", which is FK-linked from employees) rather than a
  // genuinely new subject. When the prior turn established an entity and
  // every candidate this question matched is either that same entity or
  // one of its FK-linked dimension tables, keep the prior entity — this
  // is what lets POST /api/query/follow-up regenerate a complete,
  // standalone query instead of concatenating raw text onto the old one.
  // A candidate that is NOT FK-linked to the prior entity is treated as a
  // genuinely new subject and is allowed to switch the entity as normal.
  if (followUpContext.priorEntity) {
    const priorEntityLower = followUpContext.priorEntity.toLowerCase();
    const priorTable = tables.find((t) => t.name.toLowerCase() === priorEntityLower);
    if (priorTable) {
      const fkTargets = new Set(
        priorTable.foreignKeys.map((fk) => fk.referencesTable.toLowerCase())
      );
      const hasUnrelatedCandidate = candidates.some(
        (c) => c !== priorEntityLower && !fkTargets.has(c)
      );
      if (!hasUnrelatedCandidate) {
        candidates = [priorEntityLower];
      }
    }
  }

  // Entity resolution requires an explicit entity-keyword match
  // (`candidates`) to succeed at all — a metric word alone (e.g. "price"
  // coincidentally matching a synonym on some unrelated table) is never
  // enough by itself to ground an entity the question never actually named.
  let entityName: string | null = null;
  if (candidates.length > 0) {
    entityName = candidates[0]!;
    if (candidates.length > 1) {
      const withMetric = candidates.find((name) => {
        const t = tables.find((tbl) => tbl.name.toLowerCase() === name) ?? null;
        return groundMetric(question, t) !== null;
      });
      if (withMetric) entityName = withMetric;
    } else if (
      // Only a "by X" grouping phrase (e.g. "average salary BY DEPARTMENT")
      // signals that the single matched candidate is a grouping dimension
      // rather than the real subject — in that case, an unambiguous single
      // metric-table match (salary -> employees) takes priority. Without
      // an explicit grouping phrase, the directly-named entity always wins
      // (e.g. "top 10 orders by salary" stays "orders" and is correctly
      // reported as an unground-able metric rather than silently
      // redirected to "employees").
      isGroupKeyword &&
      metricTableCandidates.length === 1 &&
      metricTableCandidates[0] !== candidates[0]
    ) {
      entityName = metricTableCandidates[0]!;
    }
  }

  if (!entityName) {
    return {
      ir,
      groundingFailed: true,
      groundingIssue: "Could not determine which table this question refers to.",
      selectedColumns: []
    };
  }

  ir.entity = entityName;
  const table = tables.find((t) => t.name.toLowerCase() === entityName) ?? null;

  const isTop = containsAny(lower, TOP_KEYWORDS) !== null;
  const isBottom = containsAny(lower, BOTTOM_KEYWORDS) !== null;
  const isAvg = containsAny(lower, AVG_KEYWORDS) !== null;
  const isCount = containsAny(lower, COUNT_KEYWORDS) !== null;
  const isDistinct = containsAny(lower, DISTINCT_KEYWORDS) !== null;
  const isGroup = isGroupKeyword;
  const aboveMatch = containsAny(lower, ABOVE_KEYWORDS);
  const belowMatch = containsAny(lower, BELOW_KEYWORDS);

  const metricName =
    groundMetric(question, table) ?? followUpMetricFallback(followUpContext, table);
  const number = extractNumber(question);

  // Implicit metric inference: a bare numeric comparison ("orders above
  // 50000") often doesn't name the column explicitly. If there's exactly
  // one plausible numeric, non-key column on the grounded table, assume
  // that's what the comparison applies to rather than asking for
  // clarification over something this unambiguous.
  const impliedMetric =
    metricName ?? ((aboveMatch || belowMatch) && table ? inferSoleNumericColumn(table) : null);

  // Grounding check: if the question clearly references a metric concept
  // (salary/amount/etc.) but it doesn't exist as a column on the grounded
  // table, that's an ungroundable request — don't guess, ask for clarification.
  const mentionsAnyMetricSynonym = Object.values(METRIC_SYNONYMS).some(
    (syns) => containsAny(lower, syns) !== null
  );
  if (
    mentionsAnyMetricSynonym &&
    !metricName &&
    (isTop || isBottom || isAvg || aboveMatch || belowMatch)
  ) {
    return {
      ir,
      groundingFailed: true,
      groundingIssue: `Could not find a matching column on '${entityName}' for the metric mentioned in the question.`,
      selectedColumns: []
    };
  }

  if (isCount) {
    ir.intent = "count";
  } else if (isDistinct) {
    ir.intent = "distinct";
  } else if (isGroup && isAvg) {
    ir.intent = "avg_min_max";
    ir.groupBy = [inferGroupColumn(lower, table, metricName)].filter(
      (v): v is string => v !== null
    );
  } else if (isAvg) {
    ir.intent = "avg_min_max";
  } else if (isGroup) {
    ir.intent = "group_comparison";
    ir.groupBy = [inferGroupColumn(lower, table, metricName)].filter(
      (v): v is string => v !== null
    );
  } else if (isTop) {
    ir.intent = "top_n";
    ir.sortDirection = "descending";
    ir.limit = number ?? 10;
  } else if (isBottom) {
    ir.intent = "bottom_n";
    ir.sortDirection = "ascending";
    ir.limit = number ?? 10;
  } else if (aboveMatch || belowMatch) {
    ir.intent = "filter";
  } else {
    ir.intent = "filter";
  }

  if (impliedMetric) {
    ir.metric = impliedMetric;
  }

  if ((aboveMatch || belowMatch) && impliedMetric && number !== null) {
    ir.filters.push({ column: impliedMetric, op: aboveMatch ? ">" : "<", value: String(number) });
  }

  const selectedColumns = inferSelectedColumns(lower, table);

  return { ir, groundingFailed: false, groundingIssue: null, selectedColumns };
}

function inferGroupColumn(
  lowerQuestion: string,
  table: SchemaTable | null,
  excludeColumn: string | null
): string | null {
  if (!table) return null;
  // Prefer an explicit "by department"/"by city" style grouping keyword
  // before falling back to a direct column-name mention — this avoids
  // mistaking the *metric* column (e.g. "salary", which is often also
  // literally present in the question) for the grouping dimension.
  if (lowerQuestion.includes("department") || lowerQuestion.includes("विभाग")) {
    const fkCol = table.foreignKeys.find((fk) =>
      fk.referencesTable.toLowerCase().includes("department")
    )?.column;
    if (fkCol) return fkCol;
  }
  if (lowerQuestion.includes("city") || lowerQuestion.includes("शहर")) {
    const cityCol = table.columns.find((c) => c.name.toLowerCase() === "city")?.name;
    if (cityCol) return cityCol;
  }
  for (const col of table.columns) {
    if (col.name === excludeColumn) continue;
    if (lowerQuestion.includes(col.name.toLowerCase())) return col.name;
  }
  return null;
}

function inferSelectedColumns(lowerQuestion: string, table: SchemaTable | null): string[] {
  if (!table) return [];
  const mentionsNames = containsAny(lowerQuestion, METRIC_SYNONYMS.name!) !== null;
  if (mentionsNames) {
    const nameCol = table.columns.find((c) => c.name.toLowerCase() === "name");
    if (nameCol) return [nameCol.name];
  }
  return [];
}

const NUMERIC_TYPE_HINTS = ["int", "numeric", "real", "decimal", "float", "double", "money"];

/** Returns the single non-primary-key, non-foreign-key numeric column on a table, if there is exactly one — used to resolve bare numeric comparisons ("orders above 50000") without an explicit column name. */
function inferSoleNumericColumn(table: SchemaTable): string | null {
  const fkColumns = new Set(table.foreignKeys.map((fk) => fk.column));
  const numericColumns = table.columns.filter(
    (c) =>
      !c.primaryKey &&
      !fkColumns.has(c.name) &&
      NUMERIC_TYPE_HINTS.some((hint) => c.type.toLowerCase().includes(hint))
  );
  return numericColumns.length === 1 ? numericColumns[0]!.name : null;
}

/** Carries forward the prior turn's metric for a follow-up question that doesn't restate it, provided the grounded table still actually has that column. */
function followUpMetricFallback(
  context: { priorMetric?: string | null },
  table: SchemaTable | null
): string | null {
  if (!context.priorMetric || !table) return null;
  const stillExists = table.columns.some((c) => c.name === context.priorMetric);
  return stillExists ? context.priorMetric : null;
}
