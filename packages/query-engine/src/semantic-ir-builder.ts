import type { DialectId, SchemaTable, SemanticIR } from "@text-to-sql/shared";

import {
  enrichQueryPlan,
  findImpossibleDateRange,
  hasWindowIntent,
  NON_TABLE_NOUNS
} from "./plan-enricher.js";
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
  "biggest",
  "best",
  "greatest",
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
  "worst",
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
  "grouped by",
  "grouping by",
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
    "people",
    "personnel",
    "workers",
    "कर्मचारी",
    "कर्मचारियों",
    "कर्मचाऱ्यांची",
    "कर्मचाऱ्यांच्या"
  ],
  departments: ["department", "departments", "विभाग", "विभागातील"],
  orders: ["order", "orders", "sales", "revenue", "purchase", "purchases", "ऑर्डर", "ऑर्डर्स"],
  customers: ["customer", "customers", "client", "clients", "buyer", "buyers"],
  products: ["product", "products", "item", "items", "sku"],
  invoices: ["invoice", "invoices", "bill", "bills"],
  users: ["user", "users", "account", "accounts", "member", "members"],
  payments: ["payment", "payments", "transaction", "transactions"],
  students: [
    "student",
    "students",
    "pupil",
    "pupils",
    "scholar",
    "scholars",
    "undergraduate",
    "undergraduates"
  ],
  courses: ["course", "courses", "class", "classes", "subject", "subjects"],
  enrollments: ["enrollment", "enrollments", "registration", "registrations"],
  scholarships: ["scholarship", "scholarships", "grant", "grants"],
  accounts: ["account", "accounts"],
  promotions: ["promotion", "promotions", "coupon", "coupons", "deal", "deals"],
  transactions: [
    "transaction",
    "transactions",
    "txn",
    "txns",
    "payment",
    "payments",
    "transfer",
    "transfers",
    "deposit",
    "deposits",
    "withdrawal",
    "withdrawals"
  ]
};

export const METRIC_SYNONYMS: Record<string, string[]> = {
  salary: [
    "salary",
    "salaries",
    "pay",
    "payroll",
    "earn",
    "earning",
    "earnings",
    "wage",
    "wages",
    "paid",
    "वेतन",
    "पगार"
  ],
  amount: ["amount", "total", "price", "राशि", "रक्कम"],
  total: [
    "total",
    "totals",
    "revenue",
    "turnover",
    "sales volume",
    "spent",
    "spend",
    "purchase",
    "order value",
    "sales",
    "made",
    "make"
  ],
  name: ["name", "names", "नाम", "नावे", "नावांची"],
  city: ["city", "शहर", "शहरात"],
  hire_date: ["hire date", "hired", "joined", "joining date"],
  order_date: ["order date", "ordered"],
  status: ["status", "स्थिति", "स्थिती"],
  gpa: ["gpa", "grade point", "grade point average"],
  credits: ["credits", "credit"],
  balance: ["balance", "balances"]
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

const needleReCache = new Map<string, RegExp>();

function needleRegex(needle: string): RegExp {
  let re = needleReCache.get(needle);
  if (!re) {
    re = new RegExp(`\\b${escapeRegExp(needle)}\\b`, "i");
    needleReCache.set(needle, re);
  }
  return re;
}

function containsAny(haystack: string, needles: readonly string[]): string | null {
  const lower = haystack.toLowerCase();
  for (const needle of needles) {
    const n = needle.toLowerCase();
    if (/^[\x20-\x7e]+$/.test(n)) {
      if (needleRegex(n).test(lower)) return needle;
    } else if (lower.includes(n)) {
      return needle;
    }
  }
  return null;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20
};

const NUMERIC_LITERAL_RE = /(?:[₹$€£¥]\s*|(?:rs\.?|inr|usd|eur|gbp)\s+)?\d[\d,]*(?:\.\d+)?/i;

function parseNumericLiteral(raw: string): number | null {
  const noCurrency = raw
    .replace(/[₹$€£¥]/g, "")
    .replace(/\b(?:rs\.?|inr|usd|eur|gbp)\b/gi, "")
    .trim();
  let digits = noCurrency.replace(/,/g, "");
  if (noCurrency.includes(",")) {
    const grouped =
      /^\d{1,3}(?:,\d{2,3})+(?:\.\d+)?$/.test(noCurrency) ||
      /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/.test(noCurrency);
    if (!grouped) digits = noCurrency.split(",")[0]!.replace(/[^\d.]/g, "");
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(digits)) return null;
  const n = Number.parseFloat(digits);
  return Number.isFinite(n) ? n : null;
}

function extractNumber(text: string): number | null {
  const normalized = normalizeDigits(text);
  const match = normalized.match(NUMERIC_LITERAL_RE);
  if (match) {
    const n = parseNumericLiteral(match[0]);
    if (n !== null) return n;
  }
  const word = normalized.match(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b(?!\s+(?:hundred|thousand|million|billion))/i
  );
  return word ? (NUMBER_WORDS[word[1]!.toLowerCase()] ?? null) : null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function groundEntityCandidates(question: string, tables: readonly SchemaTable[]): string[] {
  const lower = question.toLowerCase();
  const tableNames = new Set(tables.map((t) => t.name.toLowerCase()));
  const matches: Array<{ name: string; idx: number }> = [];

  for (const name of tableNames) {
    const idx = lower.search(new RegExp(`\\b${escapeRegExp(name)}\\b`));
    if (idx >= 0) matches.push({ name, idx });
  }
  matches.sort((a, b) => a.idx - b.idx);
  const candidates = matches.map((m) => m.name);
  if (candidates.length > 0) return candidates;

  for (const [canonical, synonyms] of Object.entries(ENTITY_SYNONYMS)) {
    if (containsAny(lower, synonyms) && tableNames.has(canonical)) {
      candidates.push(canonical);
    }
  }
  return candidates;
}

function hasUnknownEntityNoun(lower: string, tables: readonly SchemaTable[]): boolean {
  const known = new Set<string>();
  for (const t of tables) {
    const n = t.name.toLowerCase();
    known.add(n);
    if (n.endsWith("s")) known.add(n.slice(0, -1));
  }
  for (const syns of Object.values(ENTITY_SYNONYMS)) {
    for (const s of syns) {
      const w = s.toLowerCase();
      known.add(w);
      if (w.endsWith("s")) known.add(w.slice(0, -1));
    }
  }
  const words = lower.match(/[a-z]+/g) ?? [];
  for (const w of words) {
    if (w.length < 4 || !w.endsWith("s")) continue;
    const singular = w.slice(0, -1);
    if (known.has(w) || known.has(singular)) continue;
    if (NON_TABLE_NOUNS.has(w) || NON_TABLE_NOUNS.has(singular)) continue;
    return true;
  }
  return false;
}

const NUMERIC_COLUMN_TYPE = /int|numeric|decimal|float|double|real|number|money|serial/i;
const NON_METRIC_COLUMNS = new Set([
  "id",
  "_id",
  "uuid",
  "guid",
  "name",
  "city",
  "status",
  "state",
  "stage",
  "email",
  "phone",
  "address",
  "country",
  "hire_date",
  "order_date",
  "created_at",
  "updated_at",
  "department_id",
  "customer_id",
  "employee_id",
  "product_id",
  "order_id",
  "project_id",
  "role",
  "title",
  "label",
  "type",
  "kind",
  "manager_id",
  "semester",
  "grade",
  "method",
  "department",
  "description",
  "enrollment_date",
  "enrolled_date",
  "transacted_at",
  "paid_date",
  "opened_date",
  "award_date",
  "signup_date",
  "start_date",
  "end_date"
]);

function isMetricableColumn(table: SchemaTable, column: string): boolean {
  const lower = column.toLowerCase();
  if (
    [
      "salary",
      "amount",
      "total",
      "quantity",
      "price",
      "budget",
      "balance",
      "rate",
      "score"
    ].includes(lower)
  ) {
    return true;
  }
  if (NON_METRIC_COLUMNS.has(lower)) return false;
  const col = table.columns.find((c) => c.name.toLowerCase() === lower);
  if (!col) return true;
  return NUMERIC_COLUMN_TYPE.test(col.type);
}

function pluralVariants(word: string): string[] {
  const w = word.toLowerCase();
  const out = [w, `${w}s`];
  if (w.endsWith("y") && !/[aeiou]y$/.test(w)) out.push(`${w.slice(0, -1)}ies`);
  if (w.endsWith("s") && !w.endsWith("ss")) {
    out.push(w.slice(0, -1));
    out.push(`${w}es`);
  }
  return out;
}

export function metricSynonymHit(lower: string, synonyms: readonly string[]): boolean {
  return synonyms.some((s) => containsAny(lower, pluralVariants(s)));
}

function groundMetric(question: string, table: SchemaTable | null): string | null {
  const lower = question.toLowerCase();
  if (!table) return null;
  const columnNames = table.columns.map((c) => c.name.toLowerCase());
  const metricable = (name: string) =>
    isMetricableColumn(
      table,
      table.columns.find((c) => c.name.toLowerCase() === name)?.name ?? name
    );

  let best: { name: string; idx: number } | null = null;
  let bestAny: { name: string; idx: number } | null = null;
  for (const name of columnNames) {
    for (const variant of pluralVariants(name.replace(/_/g, " "))) {
      const idx = lower.search(new RegExp(`\\b${escapeRegExp(variant)}\\b`));
      if (idx < 0) continue;
      if (bestAny === null || idx < bestAny.idx) bestAny = { name, idx };
      if (metricable(name) && (best === null || idx < best.idx)) {
        best = { name, idx };
      }
      break;
    }
  }
  if (best) return best.name;
  if (bestAny) return bestAny.name;

  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (
      metricSynonymHit(lower, synonyms) &&
      columnNames.includes(canonical) &&
      metricable(canonical)
    ) {
      return canonical;
    }
  }
  return null;
}

function tablesShareFk(tables: readonly SchemaTable[], a: string, b: string): boolean {
  const ta = tables.find((t) => t.name.toLowerCase() === a);
  const tb = tables.find((t) => t.name.toLowerCase() === b);
  if (!ta || !tb) return false;
  return (
    ta.foreignKeys.some((f) => f.referencesTable.toLowerCase() === b) ||
    tb.foreignKeys.some((f) => f.referencesTable.toLowerCase() === a)
  );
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
  const GENERIC_METRIC = /^(total|amount|price|value|cost|sum)$/;
  const metricTableCandidates = tables
    .filter((t) => {
      const m = groundMetric(question, t);
      return m !== null && isMetricableColumn(t, m);
    })
    .map((t) => t.name.toLowerCase());
  const specificMetricTables = metricTableCandidates.filter((name) => {
    const t = tables.find((tbl) => tbl.name.toLowerCase() === name) ?? null;
    const m = groundMetric(question, t);
    return m !== null && !GENERIC_METRIC.test(m);
  });
  const effectiveMetricTables =
    specificMetricTables.length > 0 ? specificMetricTables : metricTableCandidates;
  const earlyRanking =
    containsAny(lower, TOP_KEYWORDS) !== null ||
    containsAny(lower, BOTTOM_KEYWORDS) !== null ||
    /\b(?:oldest|earliest|newest|latest|most\s+recent)\b/i.test(lower);
  const hasMeasureCue =
    /\b(?:total|sum|count|avg|average|mean|how\s+many|number\s+of|spent|spend|revenue|worth|payroll|salary|wage|earnings?|amount|price|value|budget|quantity|score|stock|cost)\b/i.test(
      lower
    );
  const hasDistributiveCue =
    hasMeasureCue && /\b(?:each|per|every|for every)\s+[a-z][a-z'\s]{0,30}/i.test(lower);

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
        const m = groundMetric(question, t);
        return t !== null && m !== null && isMetricableColumn(t, m);
      });
      if (withMetric) entityName = withMetric;
    } else if (
      (isGroupKeyword || (earlyRanking && hasMeasureCue) || hasDistributiveCue) &&
      !effectiveMetricTables.includes(candidates[0]!)
    ) {
      const fkMetricTables = effectiveMetricTables.filter((name) =>
        tablesShareFk(tables, name, candidates[0]!)
      );
      if (
        fkMetricTables.length === 1 &&
        fkMetricTables[0] !== candidates[0] &&
        !new RegExp(
          `\\b(?:from|in|on|using|of|for)\\s+${escapeRegExp(candidates[0]!)}\\b|\\b${escapeRegExp(candidates[0]!)}\\s+table\\b`,
          "i"
        ).test(question)
      ) {
        entityName = fkMetricTables[0]!;
      }
    }
  }

  if (!entityName && !hasUnknownEntityNoun(lower, tables)) {
    if (effectiveMetricTables.length === 1) {
      entityName = effectiveMetricTables[0]!;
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

  const isSortRange =
    /\b(?:highest|largest|biggest|maximum|max|top|lowest|smallest|least|minimum|min|bottom)\s+to\s+(?:highest|lowest|largest|smallest|biggest|least|minimum|maximum|max|min|top|bottom)\b/i.test(
      lower
    );
  const isTop = !isSortRange && containsAny(lower, TOP_KEYWORDS) !== null;
  const isBottom = !isSortRange && containsAny(lower, BOTTOM_KEYWORDS) !== null;
  const isOldest =
    /\b(?:oldest|earliest|most\s+tenured|longest\s+(?:tenured|serving|employed))\b/i.test(lower);
  const isNewest =
    /\b(?:newest|latest|most\s+recent|recently\s+(?:hired|joined|signed\s+up))\b/i.test(lower);
  const isAvg = containsAny(lower, AVG_KEYWORDS) !== null;
  const isCount = containsAny(lower, COUNT_KEYWORDS) !== null;
  const isDistinct = containsAny(lower, DISTINCT_KEYWORDS) !== null;
  const isGroup = isGroupKeyword && !hasWindowIntent(question);
  const aboveMatch = containsAny(lower, ABOVE_KEYWORDS);
  const belowMatch = containsAny(lower, BELOW_KEYWORDS);

  const groundedMetric =
    table && isMetricableColumn(table, groundMetric(question, table) ?? "\0")
      ? groundMetric(question, table)
      : null;
  const metricName = groundedMetric ?? followUpMetricFallback(followUpContext, table);
  const number = extractNumber(question);

  const impliedMetric =
    metricName ?? ((aboveMatch || belowMatch) && table ? inferSoleNumericColumn(table) : null);

  const mentionsAnyMetricSynonym = Object.values(METRIC_SYNONYMS).some((syns) =>
    metricSynonymHit(lower, syns)
  );
  if (
    mentionsAnyMetricSynonym &&
    !metricName &&
    !isCount &&
    (isTop || isBottom || isAvg || aboveMatch || belowMatch)
  ) {
    return {
      ir,
      groundingFailed: true,
      groundingIssue: "The requested metric could not be found in the available schema.",
      selectedColumns: []
    };
  }

  if (
    !metricName &&
    (isTop || isBottom) &&
    !isOldest &&
    !isNewest &&
    !isDistinct &&
    !ir.dateRange
  ) {
    return {
      ir,
      groundingFailed: true,
      groundingIssue:
        "Please specify what to rank by — for example 'top products by price' or 'best sellers by revenue'.",
      selectedColumns: []
    };
  }

  if (!metricName && (isTop || isBottom) && /\bby\s+\S/.test(lower) && table) {
    const colNames = new Set(table.columns.map((c) => c.name.toLowerCase()));
    const byPhrase = lower.match(/\bby\s+([a-z_]+(?:\s+[a-z_]+)?)\s*[.?!]?\s*$/)?.[1] ?? "";
    const lastWord = byPhrase.split(/\s+/).pop() ?? "";
    const phraseWords = byPhrase.split(/\s+/).filter(Boolean);
    const resolves =
      colNames.has(lastWord) ||
      Object.values(METRIC_SYNONYMS).some((syns) => syns.includes(lastWord)) ||
      phraseWords.some(
        (w) => colNames.has(w) || Object.values(METRIC_SYNONYMS).some((syns) => syns.includes(w))
      );
    if (byPhrase && !resolves) {
      return {
        ir,
        groundingFailed: true,
        groundingIssue: `Could not determine which column '${byPhrase}' refers to.`,
        selectedColumns: []
      };
    }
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
  } else if (isOldest || isNewest) {
    ir.intent = isOldest ? "bottom_n" : "top_n";
    ir.sortDirection = isOldest ? "ascending" : "descending";
    ir.limit = number ?? 10;
    const dateCol = table?.columns.find((c) => /date|time|_at\b/i.test(`${c.type} ${c.name}`));
    if (dateCol && !metricName) ir.metric = dateCol.name;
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

  if ((aboveMatch || belowMatch) && impliedMetric) {
    const compMatch = lower.match(
      /\b(?:above|over|more than|greater than|higher than|exceeding|below|under|less than|fewer than|lower than)\s+(?:the\s+|a\s+|an\s+)?([₹$€£¥]?\s*(?:rs\.?|inr|usd|eur|gbp)?\s*\d[\d,]*(?:\.\d+)?)/i
    );
    const compNumber = compMatch ? parseNumericLiteral(compMatch[1]!) : number;
    if (compNumber !== null) {
      ir.filters.push({
        column: impliedMetric,
        op: aboveMatch ? ">" : "<",
        value: String(compNumber)
      });
    }
  }

  const selectedColumns = inferSelectedColumns(lower, table);

  if (findImpossibleDateRange(question)) {
    return {
      ir,
      groundingFailed: true,
      groundingIssue:
        "The date conditions conflict — the start of the period is after its end. Please clarify the intended date range.",
      selectedColumns
    };
  }

  enrichQueryPlan(ir, question, tables);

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
  const selected: string[] = [];
  const seen = new Set<string>();
  const push = (name: string) => {
    if (!seen.has(name)) {
      seen.add(name);
      selected.push(name);
    }
  };

  const mentionsNames = containsAny(lowerQuestion, METRIC_SYNONYMS.name!) !== null;
  if (mentionsNames) {
    const nameCol = table.columns.find((c) => c.name.toLowerCase() === "name");
    if (nameCol) push(nameCol.name);
  }

  for (const col of table.columns) {
    const cn = col.name.toLowerCase();
    if (cn === "name") continue;
    const phrases = new Set<string>([
      cn,
      cn.replace(/_/g, " "),
      ...(cn.endsWith("s") && !cn.endsWith("ss") ? [cn.slice(0, -1)] : [`${cn}s`]),
      ...(cn.endsWith("y") ? [`${cn.slice(0, -1)}ies`] : []),
      ...(METRIC_SYNONYMS[cn] ?? [])
    ]);
    for (const phrase of [...phrases]) {
      const ws = phrase.split(" ");
      if (ws.length < 2) continue;
      const lastW = ws[ws.length - 1]!;
      const pl = /[^aeiou]y$/.test(lastW)
        ? `${lastW.slice(0, -1)}ies`
        : lastW.endsWith("s")
          ? `${lastW}es`
          : `${lastW}s`;
      if (pl !== lastW) phrases.add([...ws.slice(0, -1), pl].join(" "));
    }
    for (const phrase of phrases) {
      if (phrase.length < 2) continue;
      const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "i");
      if (re.test(lowerQuestion)) {
        push(col.name);
        break;
      }
    }
  }
  return selected;
}

export function findMetricColumnCandidates(question: string, table: SchemaTable): string[] {
  const lower = question.toLowerCase();
  const candidates = new Set<string>();
  const isMetricTyped = (col: SchemaTable["columns"][number]) =>
    NUMERIC_TYPE_HINTS.some((hint) => col.type.toLowerCase().includes(hint));

  for (const col of table.columns) {
    if (!isMetricTyped(col)) continue;
    const name = col.name.toLowerCase();
    if (name.length < 3) continue;
    const variants =
      name.endsWith("s") && !name.endsWith("ss") ? [name, name.slice(0, -1)] : [name, `${name}s`];
    const re = new RegExp(`\\b(?:${variants.map(escapeRegExp).join("|")})\\b`, "i");
    if (re.test(lower)) candidates.add(col.name);
  }

  const columnNames = new Set(table.columns.map((c) => c.name.toLowerCase()));
  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (metricSynonymHit(lower, synonyms) && columnNames.has(canonical)) {
      const actual = table.columns.find((c) => c.name.toLowerCase() === canonical);
      if (actual && isMetricTyped(actual)) candidates.add(actual.name);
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
    [...ir.groupBy, ...ir.filters.map((f) => f.column)]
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
  const isSortRange =
    /\b(?:highest|largest|biggest|maximum|max|top|lowest|smallest|least|minimum|min|bottom)\s+to\s+(?:highest|lowest|largest|smallest|biggest|least|minimum|maximum|max|min|top|bottom)\b/i.test(
      lower
    );
  const isTop = !isSortRange && containsAny(lower, TOP_KEYWORDS) !== null;
  const isBottom = !isSortRange && containsAny(lower, BOTTOM_KEYWORDS) !== null;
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

  const schemaFreeCompNumber = (() => {
    const compMatch = lower.match(
      /\b(?:above|over|more than|greater than|higher than|exceeding|below|under|less than|fewer than|lower than)\s+(?:the\s+|a\s+|an\s+)?(\d+(?:\.\d+)?)/
    );
    return compMatch ? Number.parseFloat(compMatch[1]!) : number;
  })();
  if ((aboveMatch || belowMatch) && metricName && schemaFreeCompNumber !== null) {
    ir.filters.push({
      column: metricName,
      op: aboveMatch ? ">" : "<",
      value: String(schemaFreeCompNumber)
    });
  } else if (aboveMatch || belowMatch) {
    const generic = inferGenericMetric(lower);
    if (generic && schemaFreeCompNumber !== null) {
      ir.metric = generic;
      inferredIdentifiers.push(generic);
      ir.filters.push({
        column: generic,
        op: aboveMatch ? ">" : "<",
        value: String(schemaFreeCompNumber)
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

  enrichQueryPlan(ir, question, []);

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
