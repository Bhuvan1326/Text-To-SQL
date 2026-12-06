import type { DialectId, SchemaTable, SemanticIR } from "@querypilot/shared";

import { emptyIr } from "./semantic-ir.js";

export interface IrBuildResult {
  ir: SemanticIR;
  groundingFailed: boolean;
  groundingIssue: string | null;
  selectedColumns: string[];
}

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
  orders: ["order", "orders", "sales", "ऑर्डर", "ऑर्डर्स"],
  customers: ["customer", "customers", "client", "clients", "buyer", "buyers"],
  products: ["product", "products", "item", "items", "sku"],
  invoices: ["invoice", "invoices", "bill", "bills"],
  users: ["user", "users", "account", "accounts", "member", "members"],
  payments: ["payment", "payments", "transaction", "transactions"]
};

const METRIC_SYNONYMS: Record<string, string[]> = {
  salary: [
    "salary",
    "salaries",
    "pay",
    "earn",
    "earning",
    "earnings",
    "wage",
    "wages",
    "वेतन",
    "पगार"
  ],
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

function groundEntityCandidates(question: string, tables: readonly SchemaTable[]): string[] {
  const lower = question.toLowerCase();
  const tableNames = new Set(tables.map((t) => t.name.toLowerCase()));
  const candidates: string[] = [];

  for (const name of tableNames) {
    if (lower.includes(name)) candidates.push(name);
  }
  if (candidates.length > 0) return candidates;

  for (const [canonical, synonyms] of Object.entries(ENTITY_SYNONYMS)) {
    if (containsAny(lower, synonyms) && tableNames.has(canonical)) {
      candidates.push(canonical);
    }
  }
  return candidates;
}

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
  const table = tables.find((t) => t.name.toLowerCase() === entityName.toLowerCase()) ?? null;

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

  const impliedMetric =
    metricName ?? ((aboveMatch || belowMatch) && table ? inferSoleNumericColumn(table) : null);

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
      groundingIssue: "The requested metric could not be found in the available schema.",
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

export function findMetricColumnCandidates(question: string, table: SchemaTable): string[] {
  const lower = question.toLowerCase();
  const candidates = new Set<string>();

  for (const col of table.columns) {
    const name = col.name.toLowerCase();
    if (name.length >= 3 && lower.includes(name)) candidates.add(col.name);
  }

  const columnNames = new Set(table.columns.map((c) => c.name.toLowerCase()));
  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (containsAny(lower, synonyms) && columnNames.has(canonical)) {
      const actual = table.columns.find((c) => c.name.toLowerCase() === canonical);
      if (actual) candidates.add(actual.name);
    }
  }

  return [...candidates];
}

export function detectAmbiguousMetricColumns(
  question: string,
  ir: SemanticIR,
  selectedColumns: readonly string[],
  table: SchemaTable | null
): string[] {
  if (!table || !ir.entity) return [];
  const accountedFor = new Set(
    [...ir.groupBy, ...ir.filters.map((f) => f.column), ...selectedColumns]
      .filter((c): c is string => Boolean(c))
      .map((c) => c.toLowerCase())
  );
  if (ir.dateRange?.column) accountedFor.add(ir.dateRange.column.toLowerCase());

  return findMetricColumnCandidates(question, table).filter(
    (c) => !accountedFor.has(c.toLowerCase())
  );
}

const NUMERIC_TYPE_HINTS = ["int", "numeric", "real", "decimal", "float", "double", "money"];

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

function followUpMetricFallback(
  context: { priorMetric?: string | null },
  table: SchemaTable | null
): string | null {
  if (!context.priorMetric || !table) return null;
  const stillExists = table.columns.some((c) => c.name === context.priorMetric);
  return stillExists ? context.priorMetric : null;
}

export interface SchemaFreeIrResult {
  ir: SemanticIR;
  inferredIdentifiers: string[];
  assumptions: string[];
  clarificationQuestion: string | null;
}

const SCHEMA_FREE_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "show",
  "me",
  "all",
  "top",
  "by",
  "in",
  "of",
  "with",
  "whose",
  "whom",
  "working",
  "work",
  "get",
  "list",
  "find",
  "give",
  "what",
  "which",
  "how",
  "many",
  "records",
  "rows",
  "data",
  "from",
  "for",
  "and",
  "or",
  "where",
  "is",
  "are",
  "was",
  "were",
  "do",
  "does",
  "did",
  "please",
  "want",
  "need",
  "our",
  "their",
  "new",
  "old",
  "each",
  "every",
  "per",
  "than",
  "then",
  "that",
  "this",
  "these",
  "those",
  "them",
  "they",
  "we",
  "you",
  "he",
  "she",
  "it",
  "his",
  "her",
  "my",
  "your",
  "its",
  "on",
  "at",
  "to",
  "as",
  "into",
  "over",
  "under",
  "between",
  "not",
  "no",
  "yes",
  "if",
  "when",
  "while",
  "but",
  "so",
  "such",
  "very",
  "can",
  "could",
  "should",
  "would",
  "may",
  "might",
  "must",
  "will",
  "shall",
  "has",
  "have",
  "had",
  "who",
  "whom",
  "whose",
  "about",
  "there",
  "here",
  "out",
  "up",
  "down",
  "off",
  "again",
  "once",
  "also",
  "just",
  "only",
  "own",
  "same",
  "than",
  "too",
  "very",
  "some",
  "any",
  "both",
  "few",
  "more",
  "most",
  "other",
  "much",
  "many",
  "first",
  "last",
  "next",
  "previous",
  "current",
  "everything",
  "anything",
  "something",
  "nothing",
  "details",
  "detail",
  "info",
  "information",
  "result",
  "results",
  "total",
  "amount",
  "value",
  "number",
  "count",
  "sum",
  "average",
  "min",
  "max"
]);

function inferEntityNoun(lowerQuestion: string): string | null {
  const tokens = lowerQuestion
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  for (const token of tokens) {
    if (SCHEMA_FREE_STOPWORDS.has(token)) continue;
    if (/^[a-z]+s$/.test(token) && !token.endsWith("ss")) return token;
  }
  for (const token of tokens) {
    if (SCHEMA_FREE_STOPWORDS.has(token)) continue;
    if (/^[a-z]+$/.test(token)) return token;
  }
  return null;
}

function inferGenericMetric(lowerQuestion: string): string | null {
  const match = lowerQuestion.match(
    /([a-z_][a-z0-9_]*)\s+(?:is\s+)?(?:less than|below|under|fewer than|more than|above|over|greater than)/
  );
  if (!match) return null;
  const candidate = match[1]!;
  if (SCHEMA_FREE_STOPWORDS.has(candidate)) return null;
  return candidate.replace(/\s+/g, "_");
}

function trimAtStopword(raw: string): string {
  const tokens = raw.trim().split(/\s+/);
  const kept: string[] = [];
  for (const token of tokens) {
    if (SCHEMA_FREE_STOPWORDS.has(token.toLowerCase())) break;
    kept.push(token);
  }
  return kept.join(" ").replace(/[.?!,;:]+$/, "");
}

function sqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function inferStringEqualityFilter(question: string): { column: string; value: string } | null {
  const named = question.match(/\b(?:named|called)\s+([A-Za-z][A-Za-z' -]{0,40})/);
  if (named?.[1]) {
    const value = trimAtStopword(named[1]);
    if (value.length > 0) return { column: "name", value: sqlStringLiteral(value) };
  }
  const located = question.match(
    /\b(?:based in|located in|working in|residing in|living in|in|from|at)\s+(?:the\s+)?([A-Za-z][A-Za-z'-]{0,40})/
  );
  if (located?.[1]) {
    const value = located[1].trim();
    const lowerValue = value.toLowerCase();
    if (
      value.length > 0 &&
      !SCHEMA_FREE_STOPWORDS.has(lowerValue) &&
      !(lowerValue in ENTITY_SYNONYMS) &&
      !Object.values(ENTITY_SYNONYMS).some((syns) => syns.includes(lowerValue))
    ) {
      return { column: "city", value: sqlStringLiteral(value) };
    }
  }
  return null;
}

export function buildSchemaFreeIr(
  question: string,
  followUpContext: { priorEntity?: string | null; priorMetric?: string | null } = {}
): SchemaFreeIrResult {
  const ir = emptyIr();
  const lower = question.toLowerCase();
  const assumptions: string[] = [];
  const inferredIdentifiers: string[] = [];

  let entityName: string | null = null;
  for (const [canonical, synonyms] of Object.entries(ENTITY_SYNONYMS)) {
    if (containsAny(lower, synonyms) !== null) {
      entityName = canonical;
      break;
    }
  }
  if (!entityName) entityName = inferEntityNoun(lower);
  if (!entityName && followUpContext.priorEntity) entityName = followUpContext.priorEntity;

  if (!entityName) {
    return {
      ir,
      inferredIdentifiers,
      assumptions,
      clarificationQuestion:
        "Which table or collection should this query target? Please name it (for example 'employees' or 'orders')."
    };
  }

  ir.entity = entityName;
  inferredIdentifiers.push(entityName);
  assumptions.push(
    `Table/collection '${entityName}' was inferred from the question — confirm it matches your database.`
  );

  let metricName: string | null = null;
  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (containsAny(lower, synonyms) !== null) {
      metricName = canonical;
      break;
    }
  }
  if (!metricName) metricName = inferGenericMetric(lower);

  const number = extractNumber(question);
  const isTop = containsAny(lower, TOP_KEYWORDS) !== null;
  const isBottom = containsAny(lower, BOTTOM_KEYWORDS) !== null;
  const isAvg = containsAny(lower, AVG_KEYWORDS) !== null;
  const isCount = containsAny(lower, COUNT_KEYWORDS) !== null;
  const isDistinct = containsAny(lower, DISTINCT_KEYWORDS) !== null;
  const isGroupKeyword = containsAny(lower, GROUP_KEYWORDS) !== null;
  const aboveMatch = containsAny(lower, ABOVE_KEYWORDS);
  const belowMatch = containsAny(lower, BELOW_KEYWORDS);

  if (isCount) {
    ir.intent = "count";
  } else if (isDistinct) {
    ir.intent = "distinct";
  } else if (isGroupKeyword && isAvg) {
    ir.intent = "avg_min_max";
    ir.groupBy = inferSchemaFreeGroupColumn(lower, metricName);
  } else if (isAvg) {
    ir.intent = "avg_min_max";
  } else if (isGroupKeyword) {
    ir.intent = "group_comparison";
    ir.groupBy = inferSchemaFreeGroupColumn(lower, metricName);
  } else if (isTop) {
    ir.intent = "top_n";
    ir.sortDirection = "descending";
    ir.limit = number ?? 10;
  } else if (isBottom) {
    ir.intent = "bottom_n";
    ir.sortDirection = "ascending";
    ir.limit = number ?? 10;
  } else {
    ir.intent = "filter";
  }

  if (metricName) {
    ir.metric = metricName;
    inferredIdentifiers.push(metricName);
    assumptions.push(
      `Column '${metricName}' was inferred from the question — confirm the actual column name in your database.`
    );
  }

  if ((aboveMatch || belowMatch) && metricName && number !== null) {
    ir.filters.push({
      column: metricName,
      op: aboveMatch ? ">" : "<",
      value: String(number)
    });
  } else if (aboveMatch || belowMatch) {
    const generic = inferGenericMetric(lower);
    if (generic && number !== null) {
      ir.metric = generic;
      inferredIdentifiers.push(generic);
      ir.filters.push({
        column: generic,
        op: aboveMatch ? ">" : "<",
        value: String(number)
      });
      assumptions.push(
        `Column '${generic}' was inferred from the question — confirm the actual column name in your database.`
      );
    }
  }

  const stringFilter = inferStringEqualityFilter(question);
  if (stringFilter && ir.filters.length < 2) {
    ir.filters.push({ column: stringFilter.column, op: "=", value: stringFilter.value });
    if (!inferredIdentifiers.includes(stringFilter.column)) {
      inferredIdentifiers.push(stringFilter.column);
      assumptions.push(
        `Column '${stringFilter.column}' was inferred from the question — confirm the actual column name in your database.`
      );
    }
  }

  ir.groupBy.forEach((g) => {
    if (!inferredIdentifiers.includes(g)) {
      inferredIdentifiers.push(g);
      assumptions.push(
        `Column '${g}' was inferred as the grouping column — confirm the actual column name in your database.`
      );
    }
  });

  if ((isTop || isBottom) && !number) {
    assumptions.push("No explicit count was given; defaulted to 10 rows.");
  }

  return { ir, inferredIdentifiers, assumptions, clarificationQuestion: null };
}

function inferSchemaFreeGroupColumn(lowerQuestion: string, exclude: string | null): string[] {
  for (const [canonical, synonyms] of Object.entries(ENTITY_SYNONYMS)) {
    if (canonical === exclude) continue;
    if (containsAny(lowerQuestion, synonyms) !== null) {
      const col = canonical === "departments" ? "department_id" : canonical.replace(/s$/, "");
      return [col];
    }
  }
  for (const [canonical] of Object.entries(METRIC_SYNONYMS)) {
    if (canonical === exclude) continue;
    if (lowerQuestion.includes(canonical)) return [canonical];
  }
  const afterBy = lowerQuestion.match(/\b(?:by|per|each)\s+([a-z][a-z_]{1,30})/);
  if (afterBy?.[1] && !SCHEMA_FREE_STOPWORDS.has(afterBy[1])) {
    return [afterBy[1].replace(/s$/, "")];
  }
  return [];
}
