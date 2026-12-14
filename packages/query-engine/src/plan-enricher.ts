import type { SchemaTable, SemanticIR } from "@text-to-sql/shared";

import { extractFirstNumber, NUMERIC_TOKEN_SRC, parseNumericToken } from "./semantic-numerics.js";

const SAFE_SQL_IDENT = /^[A-Za-z_][A-Za-z0-9_$]*$/;
function isSafeIdentChain(ref: string): boolean {
  return ref.split(".").every((p) => SAFE_SQL_IDENT.test(p));
}

const JOIN_PATTERN =
  /\b(?:join|joined\s+with|joined|combined\s+with|merged\s+with|paired\s+with|along\s+with|together\s+with|along with|and their|and its|with their|with its|plus their|including their|including the|and the|with the)\s+(?:the\s+|their\s+|its\s+|with\s+)?([a-zA-Z_][a-zA-Z0-9_]*)/gi;

const PAGE_PATTERN = /\bpage\s+(\d+)\b/i;
const OFFSET_PATTERN = /\boffset\s+(\d+)\b|\bskip\s+(\d+)\b/i;
const UNION_PATTERN = /\b(union|intersect|except)\b/i;
const EXISTS_PATTERN =
  /\b(?:who|that|which)\s+(?:have|has|had|owns?|placed?|made?|contains?|includes?)\b|\bwith at least one\b|\bhaving any\b/i;
const ABOVE_AVERAGE =
  /\b(?:above|over|higher than|greater than|more than|exceeding|better than)\s+(?:the\s+)?average\b/i;
const BELOW_AVERAGE =
  /\b(?:below|under|less than|lower than|fewer than|worse than)\s+(?:the\s+)?average\b/i;
const MULTI_ORDER_PATTERN = /\b(?:order by|sort by|sorted by|rank by|ranked by)\s+(.+)$/i;

const TOP_N_WORDS: Record<string, number> = {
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
const TOP_N_TOKEN = String.raw`\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty`;

function parseTopNCount(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  return TOP_N_WORDS[raw.toLowerCase()] ?? Number(raw);
}

const TOP_PER_GROUP_RE = new RegExp(
  String.raw`\b(?:(?:top|best|highest|lowest|first|latest)\s+(${TOP_N_TOKEN})|(${TOP_N_TOKEN})\s+(?:highest|lowest|top|best|earliest|latest))\s+(?:paid\s+|selling\s+|rated\s+)?([a-z]+)[\s\S]{0,60}?\b(?:in|per|for\s+each|within\s+each|of\s+each|across)\s+(?:each\s+|every\s+|the\s+)*([a-z]+)`,
  "i"
);
const GROUP_AVG_DIR_RE =
  /\b(above|over|higher\s+than|greater\s+than|more\s+than|exceeding|exceeds|better\s+than|below|under|less\s+than|lower\s+than|fewer\s+than|worse\s+than)\s+(?:the\s+|their\s+|its\s+|each\s+|every\s+)?(?!the\b|a\b|an\b|this\b|that\b|their\b|its\b|his\b|her\b|our\b|your\b|my\b|average\b|avg\b|mean\b)([a-z]+)'?s?\s+(?:average|avg|mean)\b/i;
const AVG_EACH_RE =
  /\b(?:average|avg|mean)\s+(?:of\s+|for\s+)?(?:the\s+|their\s+|its\s+)?([a-z_]+)\s+(?:in|for|per|of|by|within)\s+each\s+(?:the\s+)?([a-z]+)/i;
const GROUP_AVG_DIR_WORD_RE =
  /\b(above|over|higher|greater|more|exceed\w*|better|below|under|less|lower|fewer|worse)\b/i;

const PCT_OF_TOTAL_RE =
  /\b(?:percentage|percent|pct|share|proportion|ratio)\s+of\s+(?:the\s+)?total\b|\bwhat\s+(?:percentage|percent|share|proportion)\s+of\b/i;
const RUNNING_SHARE_RE =
  /\b(?:cumulative|running|year[-\s]to[-\s]date|ytd)\s+(?:share|percentage|percent|proportion)\b/i;
const DIFF_PREV_RE =
  /\b(?:change|difference|delta|growth|increase|decrease|gain|loss|variance|deviation)(?:\s+(?:in|of)\s+(?:the\s+)?[a-z_]+)?\s+(?:from|versus|vs\.?|compared\s+(?:to|with|against)|over)\s+(?:the\s+)?(?:previous|prior|last|preceding)\b|\b(?:month|year|week|quarter|period)[-\s]over[-\s](?:month|year|week|quarter|period)\b|\b(?:mom|yoy|qoq|wow)\b/i;
const DIFF_NEXT_RE =
  /\b(?:change|difference|delta|growth|increase|decrease|gain|loss)(?:\s+(?:in|of)\s+(?:the\s+)?[a-z_]+)?\s+(?:to|toward|versus|vs\.?|compared\s+(?:to|with|against))\s+(?:the\s+)?next\b/i;
const SLIDING_FRAME_RE =
  /\b(?:moving|rolling|sliding)\s+(?:average|avg|sum|total)\b[\s\S]{0,40}?\b(?:last|past|previous)\s+(\d+)\s+rows?\b|\b(?:average|sum|total)\s+(?:over\s+)?(?:the\s+)?(?:last|past|previous)\s+(\d+)\s+rows?\b/i;
const NTILE_RE =
  /\b(?:split|divide|group|bucket|bin)\w*\s+(?:them|it|these|those|the\s+\w+)?\s*into\s+(\d+)\s+(?:equal\s+)?(?:groups|buckets|tiers|parts|quantiles|chunks)\b|\bquartiles?\b|\bdeciles?\b/i;
const FIRST_LAST_RE =
  /\b(first|earliest|initial|last|latest|most\s+recent|newest)\s+(?:[a-z]+\s+){0,3}?(?:transaction|order|payment|record|entry|sale|purchase|[a-z]+)\s+(?:for|per|of|in)\s+each\s+(?:the\s+)?([a-z]+)/i;
const PERCENTILE_RE =
  /\bpercentile\s+rank\b|\bwhat\s+percentile\b|\bcumulative\s+distribution\b|\bpercentile\s+(?:of|for)\b/i;

const WINDOW_PATTERNS: Array<{ re: RegExp; fn: NonNullable<SemanticIR["windows"]>[number]["fn"] }> =
  [
    { re: /\bsecond\s+(?:highest|best|top|largest|biggest)\b|\brunner-?up\b/i, fn: "ROW_NUMBER" },
    { re: /\bdense rank\b|\bdense_rank\b/i, fn: "DENSE_RANK" },
    { re: /\brank(?:ed|ing)?\b|\bleaderboard\b/i, fn: "ROW_NUMBER" },
    { re: /\brow number\b|\bnumber each\b|\bnumbered\b/i, fn: "ROW_NUMBER" },
    { re: /\brunning total\b|\bcumulative\b|\brunning sum\b/i, fn: "SUM" },
    { re: /\bmoving average\b|\brunning average\b|\brolling average\b/i, fn: "AVG" },
    { re: /\bprevious\b|\bprior\b|\blast period'?s?\b|\blag\b/i, fn: "LAG" },
    { re: /\bnext period\b|\bfollowing\b|\blead\b/i, fn: "LEAD" }
  ];

const DATE_PATTERNS: Array<{
  re: RegExp;
  kind: NonNullable<NonNullable<SemanticIR["dateRange"]>["kind"]>;
  days?: number;
}> = [
  { re: /\b(?:last|this|current)\s+month\b/i, kind: "current_month" },
  { re: /\blast\s+week\b|\bthis\s+week\b|\bcurrent\s+week\b/i, kind: "past_days", days: 7 },
  {
    re: /\blast\s+quarter\b|\bthis\s+quarter\b|\bcurrent\s+quarter\b/i,
    kind: "past_days",
    days: 90
  },
  { re: /\blast\s+year\b|\bthis\s+year\b|\bcurrent\s+year\b/i, kind: "past_days", days: 365 },
  {
    re: /\bpast\s+(\d+)\s+days?\b|\blast\s+(\d+)\s+days?\b|\b(?:past|last)\s+(\d+)\s+months?\b/i,
    kind: "past_days"
  },
  { re: /\bin\s+(\d{4})\b/i, kind: "year" },
  { re: /\bbefore\s+(\d{4})\b/i, kind: "before_year" },
  { re: /\bafter\s+(\d{4})\b/i, kind: "after_year" },
  { re: /\byesterday\b/i, kind: "yesterday" },
  { re: /\btoday\b/i, kind: "today" }
];

function singular(word: string): string {
  return word.toLowerCase().endsWith("s") ? word.toLowerCase().slice(0, -1) : word.toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordRe(word: string): RegExp {
  return new RegExp(`\\b${escapeRegExp(word)}s?\\b`, "i");
}

function isPresent<T>(v: T | null | undefined): v is T {
  return v !== null && v !== undefined;
}

export const NON_TABLE_NOUNS = new Set([
  "salaries",
  "salary",
  "names",
  "name",
  "emails",
  "email",
  "phones",
  "phone",
  "ages",
  "age",
  "cities",
  "city",
  "totals",
  "total",
  "amounts",
  "amount",
  "counts",
  "count",
  "numbers",
  "number",
  "statuses",
  "status",
  "dates",
  "date",
  "prices",
  "price",
  "costs",
  "cost",
  "ratings",
  "rating",
  "scores",
  "score",
  "addresses",
  "address",
  "locations",
  "location",
  "roles",
  "role",
  "titles",
  "title",
  "types",
  "type",
  "values",
  "value",
  "results",
  "result",
  "data",
  "details",
  "detail",
  "info",
  "information",
  "records",
  "record",
  "rows",
  "row",
  "items",
  "item",
  "things",
  "thing",
  "stuff",
  "others",
  "other",
  "some",
  "any",
  "each",
  "every",
  "all",
  "both",
  "most",
  "more",
  "less",
  "few",
  "many",
  "much",
  "same",
  "different",
  "similar",
  "various",
  "several",
  "certain",
  "specific",
  "previous",
  "prior",
  "following",
  "preceding",
  "upcoming",
  "former",
  "latter",
  "series",
  "species",
  "analysis",
  "basis",
  "news",
  "always",
  "perhaps",
  "versus"
]);

function isPlausibleJoinTarget(
  candidate: string,
  tables: readonly SchemaTable[],
  knownEntities: Set<string>
): boolean {
  const c = candidate.toLowerCase();
  if (c.length < 3) return false;
  if (NON_TABLE_NOUNS.has(c) || NON_TABLE_NOUNS.has(singular(c))) return false;
  if (tables.some((t) => t.name.toLowerCase() === c)) return true;
  if (knownEntities.has(c)) return true;
  if (/^[a-z]+s$/.test(c) && c.length > 3) return true;
  return false;
}

function findJoinCondition(
  entity: string,
  target: string,
  tables: readonly SchemaTable[]
): { on: string; inferred: boolean } {
  const entityTable = tables.find((t) => t.name.toLowerCase() === entity.toLowerCase());
  const targetTable = tables.find((t) => t.name.toLowerCase() === target.toLowerCase());
  if (entityTable && targetTable) {
    const fk = entityTable.foreignKeys.find(
      (f) => f.referencesTable.toLowerCase() === target.toLowerCase()
    );
    if (fk) {
      return {
        on: `${entity}.${fk.column} = ${target}.${fk.referencesColumn}`,
        inferred: false
      };
    }
    const reverseFk = targetTable.foreignKeys.find(
      (f) => f.referencesTable.toLowerCase() === entity.toLowerCase()
    );
    if (reverseFk) {
      return {
        on: `${target}.${reverseFk.column} = ${entity}.${reverseFk.referencesColumn}`,
        inferred: false
      };
    }
  }
  const targetSingular = singular(target);
  const entitySingular = singular(entity);
  const hasCol = (t: SchemaTable | undefined, col: string) =>
    !!t?.columns.some((c) => c.name.toLowerCase() === col.toLowerCase());
  if (hasCol(entityTable, `${targetSingular}_id`)) {
    return { on: `${entity}.${targetSingular}_id = ${target}.id`, inferred: true };
  }
  if (hasCol(targetTable, `${entitySingular}_id`)) {
    return { on: `${target}.${entitySingular}_id = ${entity}.id`, inferred: true };
  }
  return {
    on: `${entity}.${targetSingular}_id = ${target}.id`,
    inferred: true
  };
}

function detectJoinKind(question: string): "inner" | "left" | "right" | "full" {
  const lower = question.toLowerCase();
  if (/\bleft (?:outer )?join\b|\ball .{0,30} including\b|\bincluding all\b/.test(lower))
    return "left";
  if (/\bright (?:outer )?join\b/.test(lower)) return "right";
  if (/\bfull (?:outer )?join\b/.test(lower)) return "full";
  return "inner";
}

function entityHasMatchingColumn(entityTable: SchemaTable | undefined, noun: string): boolean {
  if (!entityTable) return false;
  const n = noun.toLowerCase();
  const sing = singular(n);
  return entityTable.columns.some((c) => {
    const cn = c.name.toLowerCase();
    return cn === n || cn === sing;
  });
}

function detectJoins(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (!ir.entity) return;
  const entityLower = ir.entity.toLowerCase();
  const entityTable = tables.find((t) => t.name.toLowerCase() === entityLower);
  const known = new Set<string>([entityLower]);
  for (const t of tables) known.add(t.name.toLowerCase());
  const joined = new Set<string>([entityLower]);
  for (const m of question.matchAll(JOIN_PATTERN)) {
    const candidate = m[1]!.toLowerCase();
    if (candidate === entityLower || !isPlausibleJoinTarget(candidate, tables, known)) continue;
    if (
      tables.length > 0 &&
      !tables.some(
        (t) =>
          t.name.toLowerCase() === candidate ||
          singular(t.name.toLowerCase()) === singular(candidate)
      )
    ) {
      continue;
    }
    if (entityHasMatchingColumn(entityTable, candidate)) continue;
    if (ir.joins?.some((j) => j.table.toLowerCase() === candidate)) continue;
    const { on, inferred } = findJoinCondition(ir.entity, candidate, tables);
    if (inferred && tables.length > 0) {
      const targetSingular = singular(candidate);
      const entitySingular = singular(ir.entity);
      const targetTable = tables.find((t) => t.name.toLowerCase() === candidate);
      const viable =
        !!entityTable?.columns.some((c) => c.name.toLowerCase() === `${targetSingular}_id`) ||
        !!targetTable?.columns.some((c) => c.name.toLowerCase() === `${entitySingular}_id`);
      if (!viable) continue;
    }
    ir.joins = [
      ...(ir.joins ?? []),
      { table: candidate, kind: detectJoinKind(question), on, inferred }
    ];
    known.add(candidate);
    joined.add(candidate);
  }

  const lowerQ = question.toLowerCase();
  const headNoun = question
    .match(
      /\b(?:top|bottom|best|worst|highest|lowest|leading|biggest|greatest|largest|smallest|most|least)\s+\d*\s*([a-z_]+)/i
    )?.[1]
    ?.toLowerCase();
  for (const t of tables) {
    const tn = t.name.toLowerCase();
    if (joined.has(tn)) continue;
    const sing = singular(tn);
    if (!wordRe(tn).test(lowerQ) && !wordRe(sing).test(lowerQ)) continue;
    const contributes = t.columns.some(
      (c) => c.name.length > 2 && wordRe(c.name.toLowerCase()).test(lowerQ)
    );
    const isHead = headNoun !== undefined && singular(headNoun) === sing;
    if (!contributes && !isHead) continue;
    if (entityHasMatchingColumn(entityTable, tn)) continue;
    const { on, inferred } = findJoinCondition(ir.entity!, tn, tables);
    if (inferred) continue;
    ir.joins = [
      ...(ir.joins ?? []),
      { table: tn, kind: detectJoinKind(question), on, inferred: false }
    ];
    joined.add(tn);
  }

  if (
    (ir.intent === "top_n" || ir.intent === "bottom_n") &&
    ir.groupBy.length === 0 &&
    ir.metric &&
    ir.joins &&
    ir.joins.length > 0
  ) {
    const join = ir.joins[ir.joins.length - 1]!;
    const entityTable = tables.find((t) => t.name.toLowerCase() === entityLower);
    const joinTable = tables.find((t) => t.name.toLowerCase() === join.table.toLowerCase());
    const fk =
      entityTable?.foreignKeys.find(
        (f) => f.referencesTable.toLowerCase() === join.table.toLowerCase()
      ) ?? joinTable?.foreignKeys.find((f) => f.referencesTable.toLowerCase() === entityLower);
    if (fk) {
      ir.groupBy = [fk.column];
      ir.intent = "group";
    }
  }
}

const AGG_CUE_RE =
  /\b(?:avg|average|mean|total|sum|count|how many|number of|min|max|highest|lowest|top|bottom|most|least)\b/i;

function wantsGrouping(question: string): boolean {
  if (/\bgroup(?:ed|ing)?\s+by\b|\bper\b/i.test(question)) return true;
  return AGG_CUE_RE.test(question) && /\b(?:by|each|every)\b/i.test(question);
}

export function hasWindowIntent(question: string): boolean {
  return WINDOW_PATTERNS.some(({ re }) => re.test(question));
}

function detectImplicitGroupBy(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (ir.groupBy.length > 0 || !ir.entity) return;
  if (ir.intent === "top_n" || ir.intent === "bottom_n") return;
  if (!wantsGrouping(question)) return;
  if (hasWindowIntent(question)) return;
  const m = question.match(/\b(?:by|per|each|every)\s+(?:the\s+|their\s+|its\s+)?([a-z_]+)\b/i);
  const poss = question.match(
    /\b(?:their|its|his|her)\s+([a-z_]+)'?s\s+(?:[a-z_]+\s+){0,2}(?:count|number|total|average|avg)\b/i
  );
  const hit = m ?? poss;
  if (!hit) return;
  const hitIndex = hit.index ?? 0;
  const afterHit = question.slice(hitIndex + hit[0].length);
  if (
    /^\s+(?:highest\s+to\s+lowest|lowest\s+to\s+highest|ascending|descending|asc|desc|a\s+to\s+z|z\s+to\s+a|alphabetical(?:ly)?|reverse\s+alphabetical)\b/i.test(
      afterHit
    )
  ) {
    return;
  }
  const before = question.slice(0, hitIndex).toLowerCase();
  if (/(?:order|sort|rank|ranked|sorted|arrange|arranged)\s*$/.test(before)) return;
  const candidates = [
    hit[1]!.toLowerCase(),
    ...(hit === m && poss ? [poss[1]!.toLowerCase()] : [])
  ];
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  let col: { name: string } | undefined;
  let word = "";
  for (const candidate of candidates) {
    if (/^\d+$/.test(candidate)) continue;
    const found = entityTable?.columns.find(
      (c) =>
        c.name.toLowerCase() === candidate ||
        singular(c.name) === candidate ||
        c.name.toLowerCase().startsWith(candidate)
    );
    if (found) {
      col = found;
      word = candidate;
      break;
    }
  }
  if (!col) return;
  if (
    ir.metric &&
    (word === ir.metric.toLowerCase() ||
      singular(word) === singular(ir.metric) ||
      col.name.toLowerCase() === ir.metric.toLowerCase())
  ) {
    ir.metric = null;
  }
  if (col.name.toLowerCase() === ir.metric?.toLowerCase()) return;
  ir.groupBy = [col.name];
  if (ir.intent === "filter" || ir.intent === "aggregate" || ir.intent === "count") {
    ir.intent = "group";
  }
}

const ARGMAX_DIM_RE =
  /\b(?:which|what)\s+(?:the\s+)?([a-z_]+)\s+(?:has|have|with)\s+the\s+(biggest|highest|largest|most|best|greatest|worst|lowest|least|smallest)\b/i;
const ARGMAX_WITH_RE =
  /\b(?:the\s+)?([a-z_]+)\s+with\s+the\s+(biggest|highest|largest|most|best|greatest|worst|lowest|least|smallest)\b/i;
const ARGMAX_BOTTOM_WORDS = new Set(["worst", "lowest", "least", "smallest"]);

function detectArgmaxGroup(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (!ir.entity || !ir.metric || ir.groupBy.length > 0) return;
  if (
    ir.intent !== "top_n" &&
    ir.intent !== "bottom_n" &&
    ir.intent !== "filter" &&
    ir.intent !== "aggregate" &&
    ir.intent !== "group"
  ) {
    return;
  }
  const m = question.match(ARGMAX_DIM_RE) ?? question.match(ARGMAX_WITH_RE);
  if (!m) return;
  const dimWord = m[1]!.toLowerCase();
  const sup = m[2]!.toLowerCase();
  const entityLower = ir.entity.toLowerCase();
  const dimTable = tables.find((t) => {
    const tn = t.name.toLowerCase();
    return tn !== entityLower && (tn === dimWord || singular(tn) === dimWord);
  });
  if (!dimTable) return;
  const nameCol = dimTable.columns.find((c) => /^(name|title|label)$/i.test(c.name));
  if (!nameCol) return;
  const { on, inferred } = findJoinCondition(ir.entity, dimTable.name, tables);
  if (inferred) return;
  /* eslint-disable no-restricted-syntax -- plan IR value; emitted SQL is re-validated downstream */
  if (!ir.joins?.some((j) => j.table.toLowerCase() === dimTable.name.toLowerCase())) {
    ir.joins = [...(ir.joins ?? []), { table: dimTable.name, kind: "inner", on, inferred: false }];
  }
  /* eslint-enable no-restricted-syntax */
  ir.groupBy = [`${dimTable.name}.${nameCol.name}`];
  ir.intent = "group";
  ir.sortDirection = ARGMAX_BOTTOM_WORDS.has(sup) ? "ascending" : "descending";
  ir.limit = 1;
}

function promoteGroupByFkToName(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (ir.groupBy.length !== 1) return;
  const g = ir.groupBy[0]!;
  if (g.includes(".")) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  const fk = entityTable?.foreignKeys.find((f) => f.column === g);
  if (!fk) return;
  if (wordRe(g).test(question)) return;
  const parent = tables.find((t) => t.name.toLowerCase() === fk.referencesTable.toLowerCase());
  const nameCol = parent?.columns.find((c) => /^(name|title|label)$/i.test(c.name));
  if (!parent || !nameCol) return;
  if (parent.name.toLowerCase() === ir.entity!.toLowerCase()) return;
  const { on, inferred } = findJoinCondition(ir.entity!, parent.name, tables);
  if (inferred) return;
  if (!ir.joins?.some((j) => j.table.toLowerCase() === parent.name.toLowerCase())) {
    /* eslint-disable no-restricted-syntax -- plan IR value; emitted SQL is re-validated downstream */
    ir.joins = [...(ir.joins ?? []), { table: parent.name, kind: "inner", on, inferred: false }];
    /* eslint-enable no-restricted-syntax */
  }
  ir.groupBy = [`${parent.name}.${nameCol.name}`];
}

function detectJoinedGroupColumn(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (ir.groupBy.length > 0 || !ir.joins || ir.joins.length === 0) return;
  if (ir.intent === "top_n" || ir.intent === "bottom_n") return;
  if (!wantsGrouping(question)) return;
  const lower = question.toLowerCase();
  for (const j of ir.joins) {
    const jt = tables.find((t) => t.name.toLowerCase() === j.table.toLowerCase());
    if (!jt) continue;
    for (const c of jt.columns) {
      if (c.name.length <= 2) continue;
      if (wordRe(c.name.toLowerCase()).test(lower)) {
        ir.groupBy = [`${j.table}.${c.name}`];
        if (ir.intent === "filter" || ir.intent === "aggregate") ir.intent = "group";
        return;
      }
    }
  }
}

const PRESENCE_CUE_RE =
  /\b(?:have|has|having|with|reports?\s+to|reporting\s+to)\s+(?:a\s+|an\s+|the\s+)?(?:each\s+|every\s+|per\s+)?([a-z][a-z_]{1,30})\b/gi;
const GROUP_PRESENCE_CUE_RE =
  /\b(?:each|every|per)\s+(?:the\s+|their\s+|its\s+)?([a-z][a-z_]{1,30})\b/gi;

function detectPresenceFilters(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (!ir.entity) return;
  const entityLower = ir.entity.toLowerCase();
  const entityTable = tables.find((t) => t.name.toLowerCase() === entityLower);
  if (!entityTable) return;
  const selfFkCols = entityTable.foreignKeys.filter(
    (f) => f.referencesTable.toLowerCase() === entityLower
  );
  if (selfFkCols.length === 0) return;
  const lower = question.toLowerCase();
  const roles = new Set<string>();
  for (const re of [PRESENCE_CUE_RE, GROUP_PRESENCE_CUE_RE]) {
    for (const m of lower.matchAll(re)) {
      const noun = m[1]!.toLowerCase();
      for (const fk of selfFkCols) {
        const base = fk.column.toLowerCase().replace(/_id$/, "");
        if (noun === base || noun === singular(base) || singular(noun) === base) {
          roles.add(base);
        }
      }
    }
  }
  for (const role of roles) {
    const fk = selfFkCols.find((f) => f.column.toLowerCase().replace(/_id$/, "") === role);
    if (!fk) continue;
    if (ir.filters.some((f) => f.column === fk.column && /not null/i.test(`${f.op} ${f.value}`)))
      continue;
    /* eslint-disable no-restricted-syntax -- plan IR value; emitted SQL is re-validated downstream */
    ir.filters = [...ir.filters, { column: fk.column, op: "IS NOT NULL", value: "" }];
    /* eslint-enable no-restricted-syntax */
  }
}

function detectHaving(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.having && ir.having.length > 0) return;
  const havingNum = question.match(
    new RegExp(`\\bhaving\\b[^0-9]{0,60}?(${NUMERIC_TOKEN_SRC})`, "i")
  );
  const firstNum = extractFirstNumber(question);
  const havingParsed = havingNum?.[1] ? parseNumericToken(havingNum[1]) : null;
  const value =
    havingParsed && havingParsed.kind === "ok"
      ? String(havingParsed.value)
      : firstNum !== null
        ? String(firstNum)
        : null;
  if (value === null) return;
  if (/\bhaving\b/i.test(question)) {
    ir.having = [{ column: ir.metric ?? "count", op: ">", value }];
    return;
  }
  const rowLevelCmp = question.match(
    new RegExp(
      `\\b([a-z_]+)\\s+(?:more than|greater than|at least|over|above)\\s+${NUMERIC_TOKEN_SRC}`,
      "i"
    )
  );
  const cmpCol = rowLevelCmp?.[1]?.toLowerCase();
  const entityTable = ir.entity
    ? tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase())
    : undefined;
  const cmpIsColumn =
    !!cmpCol && !!entityTable?.columns.some((c) => c.name.toLowerCase() === cmpCol);
  const consumedByFilter = ir.filters.some((f) => f.value.includes(value));
  if (
    !cmpIsColumn &&
    !consumedByFilter &&
    (ir.intent === "group" || ir.intent === "group_comparison" || ir.groupBy.length > 0) &&
    /\b(?:more than|greater than|at least|over|above)\s+\d/i.test(question)
  ) {
    ir.having = [{ column: "count", op: ">", value }];
  }
}

const BARE_SORT_DIRECTION_RES: Array<{ re: RegExp; dir: "asc" | "desc" }> = [
  {
    re: /\b(?:in\s+|by\s+|sort(?:ed)?\s+(?:it\s+)?(?:in\s+)?|order(?:ed)?\s+(?:it\s+)?(?:in\s+)?)?(?:descending|desc)\s+(?:order|sort)\b|\b(?:in|by|sort(?:ed)?|order(?:ed)?)\s+descending\b|\bdescending\s*[.?!]?\s*$/i,
    dir: "desc"
  },
  {
    re: /\b(?:in\s+|by\s+|sort(?:ed)?\s+(?:it\s+)?(?:in\s+)?|order(?:ed)?\s+(?:it\s+)?(?:in\s+)?)?(?:ascending|asc)\s+(?:order|sort)\b|\b(?:in|by|sort(?:ed)?|order(?:ed)?)\s+ascending\b|\bascending\s*[.?!]?\s*$/i,
    dir: "asc"
  },
  {
    re: /\b(?:highest|largest|biggest|maximum|max|top)\s+to\s+(?:lowest|smallest|least|minimum|min|bottom)\b/i,
    dir: "desc"
  },
  {
    re: /\b(?:lowest|smallest|least|minimum|min|bottom)\s+to\s+(?:highest|largest|biggest|maximum|max|top)\b/i,
    dir: "asc"
  },
  { re: /\breverse\s+alphabetical\b|\bz\s+to\s+a\b/i, dir: "desc" },
  { re: /\balphabetical(?:ly)?\b|\ba\s+to\s+z\b|\bfrom\s+a\s+to\s+z\b/i, dir: "asc" }
];

const TRAILING_DIRECTION_RE =
  /\s*\b(?:(?:in|by|sort(?:ed)?|order(?:ed)?)\s+)?(?:ascending|descending|asc|desc|highest\s+to\s+lowest|lowest\s+to\s+highest|a\s+to\s+z|z\s+to\s+a|reverse\s+alphabetical|alphabetical(?:ly)?)\b\s*[.?!]?\s*$/i;

function bareSortDirection(question: string): "asc" | "desc" | null {
  for (const p of BARE_SORT_DIRECTION_RES) {
    if (p.re.test(question)) return p.dir;
  }
  return null;
}

function columnMentionPattern(colName: string): RegExp {
  const base = escapeRegExp(colName.toLowerCase().replace(/_/g, "[\\s_]+"));
  let stem = base;
  if (/y$/.test(colName.toLowerCase())) stem = `${base.slice(0, -1)}(?:y|ies)`;
  else if (/[^aeiou]s$/.test(colName.toLowerCase())) stem = `${base}(?:s|es)?`;
  else stem = `${base}(?:s|es)?`;
  return new RegExp(`\\b${stem}\\b`, "i");
}

function mentionedOrderColumn(
  question: string,
  entityTable: SchemaTable | undefined
): string | null {
  if (!entityTable) return null;
  const lowerQ = question.toLowerCase();
  for (const c of entityTable.columns) {
    if (c.primaryKey) continue;
    if (columnMentionPattern(c.name).test(lowerQ)) return c.name;
  }
  return null;
}

function detectOrderBy(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.orderBy && ir.orderBy.length > 0) return;
  const direction = bareSortDirection(question);
  const orderQuestion = direction ? question.replace(TRAILING_DIRECTION_RE, "") : question;
  const entityTable = ir.entity
    ? tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase())
    : undefined;
  const multi = orderQuestion.match(MULTI_ORDER_PATTERN);
  const single =
    !multi && (ir.intent === "top_n" || ir.intent === "bottom_n" || isPresent(ir.offset))
      ? orderQuestion.match(/\bby\s+([a-z_]+)\s*[.?!]?\s*$/i)
      : null;
  const m = multi ?? single;
  if (!m) {
    const metricCol = ir.metric?.split(".").pop();
    if (
      (ir.intent === "top_n" || ir.intent === "bottom_n") &&
      ir.groupBy.length === 0 &&
      metricCol &&
      /^[A-Za-z_]\w*$/.test(metricCol)
    ) {
      ir.orderBy = [
        {
          expr: metricCol,
          direction: ir.sortDirection === "descending" ? "desc" : "asc"
        }
      ];
    } else if (direction) {
      ir.sortDirection = direction === "desc" ? "descending" : "ascending";
      if (ir.groupBy.length === 0 && !ir.dateTrunc) {
        const metricBase = ir.metric?.split(".").pop();
        const expr =
          metricBase && /^[A-Za-z_]\w*$/.test(metricBase)
            ? metricBase
            : (mentionedOrderColumn(question, entityTable) ??
              entityTable?.columns.find((c) => c.primaryKey)?.name ??
              entityTable?.columns.find((c) => !c.primaryKey)?.name ??
              entityTable?.columns[0]?.name);
        if (expr) ir.orderBy = [{ expr, direction }];
      }
    } else {
      return;
    }
  } else {
    const rest = m[1]!.replace(/[.?!]+$/, "");
    const parts = rest.split(/\s*(?:,| then | and then )\s*/i).filter(Boolean);
    if (parts.length < (multi ? 2 : 1)) return;
    const asc = /\bascending\b|\basc\b|\blowest\b|\bleast\b/i.test(question);
    const desc = /\bdescending\b|\bdesc\b|\bhighest\b|\bmost\b|\blargest\b/i.test(question);
    const dir = desc ? "desc" : asc ? "asc" : ir.sortDirection === "descending" ? "desc" : "asc";
    const stripQualifiers = (p: string): string => {
      const cleaned = p.trim().replace(/\s+(?:ascending|descending|asc|desc)$/i, "");
      const tokens = cleaned.split(/\s+/);
      const last = tokens[tokens.length - 1]!;
      const first = tokens[0]!.toLowerCase();
      if (
        tokens.length > 1 &&
        /^(highest|lowest|total|average|avg|most|least|max|min|top|bottom|greatest|smallest)$/i.test(
          first
        )
      ) {
        return last;
      }
      return cleaned.replace(/\s+/g, "_");
    };
    ir.orderBy = parts.slice(0, 4).map((p) => ({ expr: stripQualifiers(p), direction: dir }));
  }

  if (!ir.orderBy || ir.orderBy.length === 0) return;
  if (entityTable) {
    {
      const colNames = new Set(entityTable.columns.map((c) => c.name.toLowerCase()));
      const valid = ir.orderBy.filter((o) => colNames.has(o.expr.toLowerCase()));
      ir.orderBy = valid.length > 0 ? valid : undefined;
      const pk = entityTable.columns.find((c) => c.primaryKey)?.name;
      const truncated =
        isPresent(ir.limit) ||
        isPresent(ir.offset) ||
        ir.intent === "top_n" ||
        ir.intent === "bottom_n";
      if (pk && truncated && ir.groupBy.length === 0 && ir.orderBy && ir.orderBy.length > 0) {
        const lastExpr = ir.orderBy[ir.orderBy.length - 1]!.expr;
        if (lastExpr !== pk && !lastExpr.endsWith(`.${pk}`)) {
          ir.orderBy.push({ expr: `${entityTable.name}.${pk}`, direction: "asc" });
        }
      }
    }
  }
}

function detectOffset(ir: SemanticIR, question: string): void {
  if (isPresent(ir.offset)) return;
  const off = question.match(OFFSET_PATTERN);
  if (off) {
    ir.offset = Number(off[1] ?? off[2]);
    return;
  }
  const page = question.match(PAGE_PATTERN);
  if (page) {
    const p = Number(page[1]);
    if (p > 1) {
      if (!isPresent(ir.limit)) ir.limit = 10;
      ir.offset = (p - 1) * ir.limit;
    }
  }
}

const WINDOW_FILLER = new Set([
  "the",
  "a",
  "an",
  "of",
  "their",
  "its",
  "each",
  "every",
  "per",
  "within",
  "for",
  "in",
  "on",
  "by",
  "and",
  "all",
  "any"
]);

function resolveWindowColumn(
  phrase: string,
  table: SchemaTable | undefined,
  ir: SemanticIR
): string | null {
  if (!table || !phrase) return null;
  const words = phrase
    .toLowerCase()
    .split(/[^a-z_]+/)
    .filter((w) => w.length > 0 && !WINDOW_FILLER.has(w));
  if (words.length === 0) return null;
  const joined = words.join("_");
  const last = words[words.length - 1]!;
  const stem = joined.replace(/_(?:date|time|at|on|in)$/, "").replace(/(?:date|time|at)$/, "");
  const usableStem = stem.length >= 3 ? stem : null;

  const exact = table.columns.find(
    (c) =>
      c.name.toLowerCase() === joined ||
      c.name.toLowerCase() === last ||
      (usableStem !== null && c.name.toLowerCase().startsWith(usableStem))
  );
  if (exact) return exact.name;

  const fkHit = table.foreignKeys.find((f) => {
    const base = f.column.replace(/_id$/i, "").toLowerCase();
    return base === joined || base === last || base === singular(last);
  });
  if (fkHit) return fkHit.column;

  const prefix = table.columns.find(
    (c) => c.name.toLowerCase().startsWith(joined) || joined.startsWith(c.name.toLowerCase())
  );
  if (prefix) return prefix.name;

  const lastHit = table.columns.find(
    (c) =>
      c.name.toLowerCase() === last ||
      c.name.toLowerCase().startsWith(last) ||
      last.startsWith(c.name.toLowerCase())
  );
  if (lastHit) return lastHit.name;

  if (ir.metric && table.columns.some((c) => c.name === ir.metric)) return ir.metric;
  return null;
}

function windowOrderClause(
  orderCol: string,
  orderDir: string,
  table: SchemaTable | undefined
): string {
  const base = `${orderCol}${orderDir}`;
  const pk = table?.columns.find((c) => c.primaryKey)?.name;
  if (!pk || orderCol === pk || orderCol.endsWith(`.${pk}`)) return base;
  return `${base}, ${table!.name}.${pk}`;
}

function detectWindows(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.windows && ir.windows.length > 0) return;
  const lower = question.toLowerCase();
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  if (process.env.QP_DEBUG_WINDOWS) {
    console.error(
      "[win]",
      question,
      "| groupBy=",
      JSON.stringify(ir.groupBy),
      "| joins=",
      JSON.stringify(ir.joins)
    );
  }

  const perMatch = lower.match(
    /\b(?:per|each|within|for every|for each)\s+(?:each\s+|every\s+)?([a-z_]+(?:\s+[a-z_]+){0,2})/i
  );
  const partitionPhrase = perMatch?.[1] ?? null;
  if (process.env.QP_DEBUG_WINDOWS) {
    console.error("[win] perMatch=", JSON.stringify(perMatch?.[0]), "phrase=", partitionPhrase);
  }
  const partitionBy =
    ir.groupBy.length > 0
      ? [...ir.groupBy]
      : partitionPhrase
        ? (() => {
            const col = resolveWindowColumn(partitionPhrase, entityTable, ir);
            return col ? [col] : undefined;
          })()
        : undefined;

  const dateCol = entityTable?.columns.find(
    (c) => /date|time/i.test(c.type) || /(_at|_date|_time)$/i.test(c.name)
  )?.name;
  const explicitOrder =
    question.match(
      /\b(?:ordered?|sorted?|ranked?|arranged|sequenced?)\s+by\s+([a-z_]+(?:\s+[a-z_]+){0,2})/i
    )?.[1] ??
    question.match(/\b(?:rank|order|sort|arrange)\s+\w+\s+by\s+([a-z_]+(?:\s+[a-z_]+){0,2})/i)?.[1];
  const orderPhrase = explicitOrder ?? null;
  const orderCol = orderPhrase
    ? (resolveWindowColumn(orderPhrase, entityTable, ir) ??
      ir.dateRange?.column ??
      dateCol ??
      ir.metric ??
      undefined)
    : (ir.dateRange?.column ?? dateCol ?? ir.metric ?? ir.entity ?? undefined);
  const wantsAsc = /\b(?:asc|ascending|lowest|bottom|least|oldest|earliest|smallest)\b/i.test(
    question
  );
  const wantsDesc =
    /\b(?:desc|descending|highest|top|largest|biggest|most|best|newest|latest|greatest)\b/i.test(
      question
    );

  const WINDOW_ALIAS: Record<string, string> = {
    ROW_NUMBER: "rank",
    RANK: "rank",
    DENSE_RANK: "rank",
    SUM: "running_total",
    AVG: "moving_avg",
    LAG: "lag_value",
    LEAD: "lead_value"
  };

  const peerAvg = question.match(
    /\b(?:next to|alongside|beside|compared (?:to|with|against)|versus|vs\.?)\b[\s\S]*?\b(?:average|avg|mean)\b/i
  );
  const peerDim =
    question.match(
      /\b(?:their|its|his|her|the|each|every)\s+([a-z]+)'?s?\s+(?:average|avg|mean)\b/i
    )?.[1] ??
    question.match(
      /\beach\s+([a-z]+)'s\b[\s\S]{0,80}?\b(?:next to|alongside|beside|compared (?:to|with|against)|versus|vs\.?)\s+(?:its|their|the)\s+(?:average|avg|mean)\b/i
    )?.[1];
  const peerAvgCol = question.match(
    /\b(?:average|avg|mean)\s+(?:of\s+|for\s+)?(?:the\s+|their\s+|its\s+)?([a-z_]+)/i
  )?.[1];
  if (peerAvg && peerDim && entityTable) {
    const partCol = resolveWindowColumn(peerDim.toLowerCase(), entityTable, ir);
    const resolvedAvg = peerAvgCol
      ? resolveWindowColumn(peerAvgCol.toLowerCase(), entityTable, ir)
      : null;
    const avgColIsNumeric = (col: string | null): boolean => {
      if (!col) return false;
      const base = col.split(".").pop()!.toLowerCase();
      const c = entityTable.columns.find((x) => x.name.toLowerCase() === base);
      return (
        c !== undefined &&
        /int|numeric|decimal|float|double|real|number|amount|total|price|cost|salary|balance|score|gpa|credit|quantity|rate|percent/i.test(
          `${c.type} ${c.name}`
        )
      );
    };
    const avgCol =
      (resolvedAvg && avgColIsNumeric(resolvedAvg) ? resolvedAvg : null) ??
      ir.metric ??
      resolvedAvg ??
      null;
    if (partCol && avgCol) {
      ir.windows = [
        {
          fn: "AVG",
          alias: `avg_${avgCol.split(".").pop()}`,
          partitionBy: [partCol],
          orderBy: "",
          column: avgCol
        }
      ];
      ir.intent = "filter";
      ir.aggFn = undefined;
      if (ir.groupBy.length > 0) ir.groupBy = [];
      return;
    }
  }

  for (const { re, fn } of WINDOW_PATTERNS) {
    if (re.test(question)) {
      const isRankFn = fn === "RANK" || fn === "DENSE_RANK" || fn === "ROW_NUMBER";
      const orderDir = orderCol && (wantsDesc || (!wantsAsc && isRankFn)) ? " DESC" : "";
      const windowColumn = (() => {
        if (ir.metric && (fn === "SUM" || fn === "AVG" || fn === "LAG" || fn === "LEAD")) {
          return ir.metric;
        }
        if (fn === "LAG" || fn === "LEAD") {
          const m = question.match(
            /\b(?:previous|prior|last|preceding|next|following)\s+(?:[a-z_]+'?s\s+)?([a-z_]+)/i
          );
          const resolved = m?.[1] ? resolveWindowColumn(m[1].toLowerCase(), entityTable, ir) : null;
          if (resolved) return resolved;
        }
        if (fn === "AVG" && entityTable) {
          const num = entityTable.columns.find(
            (c) =>
              /int|numeric|decimal|float|double|real|number/i.test(c.type) &&
              c.name.toLowerCase() !== "id"
          );
          if (num) return num.name;
        }
        return undefined;
      })();
      ir.windows = [
        {
          fn,
          alias: WINDOW_ALIAS[fn],
          ...(partitionBy ? { partitionBy } : {}),
          ...(orderCol ? { orderBy: windowOrderClause(orderCol, orderDir, entityTable) } : {}),
          ...(windowColumn ? { column: windowColumn } : {})
        }
      ];
      if (orderCol && (!ir.orderBy || ir.orderBy.length === 0)) {
        const baseCol = orderCol.split(/\s+/)[0]!;
        ir.orderBy = [
          {
            expr: baseCol,
            direction: orderDir.includes("DESC") ? "desc" : "asc"
          }
        ];
      }
      ir.groupBy = [];
      if (
        ir.intent === "group" ||
        ir.intent === "group_comparison" ||
        ir.intent === "avg_min_max" ||
        ir.intent === "aggregate" ||
        ir.intent === "count"
      ) {
        ir.intent = "filter";
        ir.aggFn = undefined;
      }
      return;
    }
  }
}

function firstNumericColumn(table: SchemaTable): string | null {
  const c = table.columns.find(
    (col) =>
      col.name.toLowerCase() !== "id" &&
      /int|numeric|decimal|float|double|real|number|amount|total|price|cost|salary|balance|score|gpa|credit|quantity|rate|percent/i.test(
        `${col.type} ${col.name}`
      )
  );
  return c?.name ?? null;
}

function ensureRowLevelIntent(ir: SemanticIR): void {
  if (ir.groupBy.length > 0) ir.groupBy = [];
  if (
    ir.intent === "group" ||
    ir.intent === "group_comparison" ||
    ir.intent === "avg_min_max" ||
    ir.intent === "aggregate" ||
    ir.intent === "count"
  ) {
    ir.intent = "filter";
    ir.aggFn = undefined;
  }
}

function analyticalOrderCol(
  question: string,
  table: SchemaTable,
  ir: SemanticIR,
  allowByFallback = false
): string | null {
  const explicit =
    question.match(
      /\b(?:ordered?|sorted?|ranked?|arranged|sequenced?)\s+by\s+([a-z_]+(?:\s+[a-z_]+){0,2})/i
    )?.[1] ??
    question.match(/\b(?:rank|order|sort|arrange)\s+\w+\s+by\s+([a-z_]+(?:\s+[a-z_]+){0,2})/i)?.[1];
  const phrase =
    explicit ??
    (allowByFallback ? question.match(/\bby\s+([a-z_]+(?:\s+[a-z_]+){0,2})/i)?.[1] : undefined);
  if (phrase) {
    const resolved = resolveWindowColumn(phrase, table, ir);
    if (resolved) return resolved;
  }
  const dateCol = table.columns.find(
    (c) => /date|time/i.test(c.type) || /(_at|_date|_time)$/i.test(c.name)
  )?.name;
  return ir.dateRange?.column ?? dateCol ?? null;
}

function resolvePartitionCol(noun: string, table: SchemaTable, ir: SemanticIR): string | null {
  const raw = noun
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();
  const words = raw.split(/\s+/).filter(Boolean);
  const candidates = [raw, ...words.slice(-2), words[words.length - 1]!].filter(Boolean);
  for (const cand of candidates) {
    const fk = table.foreignKeys.find((f) => {
      const base = f.column.replace(/_id$/i, "").toLowerCase();
      return base === cand || base === singular(cand) || singular(base) === singular(cand);
    });
    if (fk) return fk.column;
    const col = table.columns.find((c) => {
      const cn = c.name.toLowerCase();
      return (
        cn === cand ||
        cn === singular(cand) ||
        singular(cn) === singular(cand) ||
        cn.startsWith(`${singular(cand)}_`) ||
        cn.endsWith(`_${singular(cand)}`)
      );
    });
    if (col) return col.name;
  }
  const viaWindow = resolveWindowColumn(noun, table, ir);
  return viaWindow === ir.metric ? null : viaWindow;
}

function analyticalPartitionCol(
  question: string,
  table: SchemaTable,
  ir: SemanticIR
): string | null {
  const perMatch = question
    .toLowerCase()
    .match(
      /\b(?:per|each|within|for every|for each)\s+(?:each\s+|every\s+)?([a-z_]+(?:\s+[a-z_]+){0,2})/i
    );
  const phrase = perMatch?.[1];
  if (!phrase) return null;
  return resolvePartitionCol(phrase, table, ir);
}

function detectAnalytical(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  if (!entityTable) return;

  const frameM = question.match(SLIDING_FRAME_RE);
  if (frameM && (ir.windows?.length ?? 0) > 0) {
    const n = Math.max(1, Number(frameM[1] ?? frameM[2]));
    for (const w of ir.windows!) {
      if ((w.fn === "SUM" || w.fn === "AVG") && !w.frame) w.frame = { preceding: n };
    }
  }

  const addWindow = (w: NonNullable<SemanticIR["windows"]>[number]): void => {
    const dup = ir.windows?.some((x) => x.fn === w.fn && x.alias === w.alias);
    if (!dup) (ir.windows ??= []).push(w);
  };

  const ntileM = question.match(NTILE_RE);
  if (ntileM && !(ir.windows ?? []).some((w) => w.fn === "NTILE")) {
    const buckets = ntileM[1] ? Number(ntileM[1]) : /quartile/i.test(question) ? 4 : 10;
    const ord = analyticalOrderCol(question, entityTable, ir, true) ?? ir.metric;
    if (ord) {
      addWindow({
        fn: "NTILE",
        offset: buckets,
        orderBy: windowOrderClause(ord, "", entityTable),
        alias: "bucket"
      });
      ensureRowLevelIntent(ir);
    }
  }

  const flM = question.match(FIRST_LAST_RE);
  const hasFirstWord = /\b(?:first|earliest|initial)\b/i.test(question);
  const hasLastWord = /\b(?:last|latest|most\s+recent|newest)\b/i.test(question);
  if (
    flM &&
    hasFirstWord &&
    hasLastWord &&
    !(ir.windows ?? []).some((w) => w.fn === "FIRST_VALUE" || w.fn === "LAST_VALUE")
  ) {
    const partCol = resolvePartitionCol(flM[2]!, entityTable, ir);
    const ord = analyticalOrderCol(question, entityTable, ir, true);
    const metric = ir.metric ?? firstNumericColumn(entityTable);
    if (partCol && ord && metric && entityTable.columns.some((c) => c.name === metric)) {
      for (const [fn, dir, alias] of [
        ["FIRST_VALUE", "", "first_value"],
        ["LAST_VALUE", " DESC", "last_value"]
      ] as const) {
        addWindow({
          fn,
          column: metric,
          partitionBy: [partCol],
          orderBy: windowOrderClause(ord, dir, entityTable),
          alias,
          ...(fn === "LAST_VALUE" ? { frame: "unbounded_both" as const } : {})
        });
      }
      ensureRowLevelIntent(ir);
    }
  }

  if (PERCENTILE_RE.test(question)) {
    const cum = /cumulative\s+distribution/i.test(question);
    const fn = cum ? ("CUME_DIST" as const) : ("PERCENT_RANK" as const);
    const ord = analyticalOrderCol(question, entityTable, ir, true) ?? ir.metric;
    if (ord && !(ir.windows ?? []).some((w) => w.fn === fn)) {
      addWindow({
        fn,
        orderBy: windowOrderClause(ord, "", entityTable),
        alias: cum ? "cume_dist" : "percentile_rank"
      });
      ensureRowLevelIntent(ir);
    }
  }

  if (
    ir.groupBy.length > 0 ||
    !ir.metric ||
    !entityTable.columns.some((c) => c.name === ir.metric)
  ) {
    return;
  }
  const metric = ir.metric;
  const partitionBy = analyticalPartitionCol(question, entityTable, ir) ?? undefined;
  const orderCol = analyticalOrderCol(question, entityTable, ir);
  const orderBy = orderCol ? windowOrderClause(orderCol, "", entityTable) : undefined;
  const has = (kind: NonNullable<SemanticIR["analyticalCols"]>[number]["kind"]) =>
    (ir.analyticalCols ?? []).some((a) => a.kind === kind && a.column === metric);
  const push = (
    kind: NonNullable<SemanticIR["analyticalCols"]>[number]["kind"],
    alias: string,
    withOrder: boolean
  ) => {
    if (has(kind)) return;
    (ir.analyticalCols ??= []).push({
      kind,
      column: metric,
      alias,
      ...(partitionBy ? { partitionBy: [partitionBy] } : {}),
      ...(withOrder && orderBy ? { orderBy } : {})
    });
  };

  let added = false;
  if (PCT_OF_TOTAL_RE.test(question)) {
    push("pct_of_total", "pct_of_total", false);
    added = true;
  }
  if (RUNNING_SHARE_RE.test(question) && orderBy) {
    push("running_share", "running_share", true);
    added = true;
  }
  if (DIFF_PREV_RE.test(question) && orderBy) {
    push("diff_prev", "change_from_prev", true);
    added = true;
  }
  if (DIFF_NEXT_RE.test(question) && orderBy) {
    push("diff_next", "change_to_next", true);
    added = true;
  }
  if (!added) return;

  const lagged = new Set(["diff_prev", "diff_next"]);
  if ((ir.analyticalCols ?? []).some((a) => lagged.has(a.kind) && a.column === metric)) {
    ir.windows = ir.windows?.filter(
      (w) => !((w.fn === "LAG" || w.fn === "LEAD") && (w.column ?? ir.metric) === metric)
    );
  }
  ensureRowLevelIntent(ir);
}

function prunePartitionJoins(
  ir: SemanticIR,
  entityTable: SchemaTable,
  groupCol: string,
  groupNoun: string
): void {
  if (!ir.joins || ir.joins.length === 0) return;
  const names = new Set<string>();
  const fk = entityTable.foreignKeys.find((f) => f.column === groupCol);
  if (fk?.referencesTable) {
    const rt = fk.referencesTable.toLowerCase();
    names.add(rt);
    names.add(singular(rt));
  }
  const last =
    groupNoun
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean)
      .pop() ?? groupNoun.toLowerCase();
  for (const cand of [last, singular(last), `${last}s`, `${last}es`]) names.add(cand);
  const kept = ir.joins.filter((j) => {
    const jt = j.table.toLowerCase();
    return !names.has(jt) && !names.has(singular(jt));
  });
  if (kept.length !== ir.joins.length) {
    ir.joins = kept.length > 0 ? kept : undefined;
  }
}

function applyRankedCte(
  ir: SemanticIR,
  entityTable: SchemaTable,
  groupCol: string,
  orderByClause: string,
  groupNoun: string,
  outerWhere: Array<{ column: string; op: string; value: string }>
): void {
  ir.ctes = [
    {
      name: "ranked",
      kind: "ranked_rows",
      table: entityTable.name,
      windows: [
        {
          fn: "ROW_NUMBER",
          partitionBy: [groupCol],
          orderBy: orderByClause,
          alias: "rn"
        }
      ],
      innerFilters: ir.filters.map((f) => ({ ...f })),
      innerDateRange: ir.dateRange ? { ...ir.dateRange } : undefined,
      outerWhere
    }
  ];
  ir.limit = null;
  prunePartitionJoins(ir, entityTable, groupCol, groupNoun);
  ensureRowLevelIntent(ir);
}

function detectCtes(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.ctes && ir.ctes.length > 0) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  if (!entityTable) return;

  const topM = question.match(TOP_PER_GROUP_RE);
  if (topM) {
    const groupCol = resolvePartitionCol(topM[4]!, entityTable, ir);
    if (groupCol) {
      const span = topM[0];
      const byM = span.match(
        /\bby\s+([a-z_]+(?:\s+[a-z_]+){0,1})\s+(?=in\b|per\b|for\b|within\b|of\b|across\b)/i
      );
      const wantsDesc = /\b(?:highest|top|best|latest|newest|largest|biggest|most|greater)\b/i.test(
        question
      );
      const wantsAsc =
        /\b(?:lowest|bottom|worst|first|earliest|initial|least|smallest|fewest)\b/i.test(question);
      const dir = wantsAsc && !wantsDesc ? "" : " DESC";
      const tailM = question
        .slice((topM.index ?? 0) + topM[0].length)
        .match(/\bby\s+([a-z_]+(?:\s+[a-z_]+){0,1})/i);
      const orderCol =
        (byM?.[1] ? resolveWindowColumn(byM[1], entityTable, ir) : null) ??
        (tailM?.[1] ? resolveWindowColumn(tailM[1], entityTable, ir) : null) ??
        ir.metric ??
        firstNumericColumn(entityTable);
      if (orderCol && entityTable.columns.some((c) => c.name === orderCol)) {
        applyRankedCte(
          ir,
          entityTable,
          groupCol,
          windowOrderClause(orderCol, dir, entityTable),
          topM[4]!,
          [{ column: "rn", op: "<=", value: String(parseTopNCount(topM[1] ?? topM[2])) }]
        );
        return;
      }
    }
  }

  const flM = question.match(FIRST_LAST_RE);
  const hasFirstWord = /\b(?:first|earliest|initial)\b/i.test(question);
  const hasLastWord = /\b(?:last|latest|most\s+recent|newest)\b/i.test(question);
  if (flM && !(hasFirstWord && hasLastWord)) {
    const isLast = /last|latest|most\s+recent|newest/i.test(flM[1]!);
    const partCol = resolvePartitionCol(flM[2]!, entityTable, ir);
    const ord = analyticalOrderCol(question, entityTable, ir, true);
    const metric = ir.metric ?? firstNumericColumn(entityTable);
    if (partCol && ord && metric && entityTable.columns.some((c) => c.name === metric)) {
      applyRankedCte(
        ir,
        entityTable,
        partCol,
        windowOrderClause(ord, isLast ? " DESC" : "", entityTable),
        flM[2]!,
        [{ column: "rn", op: "=", value: "1" }]
      );
      return;
    }
  }

  let groupNoun: string | undefined;
  let above: boolean | undefined;
  let metricHint: string | undefined;
  const dirM = question.match(GROUP_AVG_DIR_RE);
  if (dirM) {
    above = /above|over|higher|greater|more|exceed|better/i.test(dirM[1]!);
    groupNoun = dirM[2];
  } else {
    const avgM = question.match(AVG_EACH_RE);
    if (avgM && GROUP_AVG_DIR_WORD_RE.test(question)) {
      metricHint = avgM[1];
      groupNoun = avgM[2];
      above = /above|over|higher|greater|more|exceed|better/i.test(question);
    }
  }
  if (!groupNoun) return;
  const groupCol = resolvePartitionCol(groupNoun, entityTable, ir);
  const metric =
    ir.metric ??
    (metricHint ? resolveWindowColumn(metricHint, entityTable, ir) : null) ??
    firstNumericColumn(entityTable);
  if (!groupCol || !metric || !entityTable.columns.some((c) => c.name === metric)) return;

  const aggAlias = `avg_${metric.split(".").pop()}`;
  const base = singular(groupNoun).replace(/[^a-z0-9]+/g, "_") || "grp";
  const cteName = `${base}_avg`;
  ir.ctes = [
    {
      name: cteName,
      kind: "group_lookup",
      table: entityTable.name,
      groupBy: [groupCol],
      aggs: [{ fn: "AVG", column: metric, alias: aggAlias }],
      joinOn: `${entityTable.name}.${groupCol} = ${cteName}.${groupCol}`,
      outerWhere: [
        {
          column: `${entityTable.name}.${metric}`,
          op: above === false ? "<" : ">",
          value: `${cteName}.${aggAlias}`
        }
      ]
    }
  ];
  prunePartitionJoins(ir, entityTable, groupCol, groupNoun);
  ensureRowLevelIntent(ir);
  ir.filters = ir.filters.filter(
    (f) =>
      !(
        f.op === "RAW" &&
        new RegExp(`AVG\\s*\\([\\s\\S]*FROM\\s+${escapeRegExp(entityTable.name)}\\b`, "i").test(
          f.value
        )
      )
  );
}

function detectSetOps(ir: SemanticIR, question: string): void {
  if (ir.setOps && ir.setOps.length > 0) return;
  const m = question.match(UNION_PATTERN);
  if (!m) return;
  const op = m[1]!.toUpperCase() as "UNION" | "INTERSECT" | "EXCEPT";
  ir.setOps = [op];
}

function detectSubqueries(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (!ir.entity) return;
  const lower = question.toLowerCase();
  if (ABOVE_AVERAGE.test(question) || BELOW_AVERAGE.test(question)) {
    const op = ABOVE_AVERAGE.test(question) ? ">" : "<";
    const col = ir.metric ?? "value";
    if (!isSafeIdentChain(col) || !isSafeIdentChain(ir.entity!)) return;
    ir.subqueries = [
      {
        kind: "scalar",
        table: ir.entity,
        description: `average of ${col}`
      }
    ];
    /* eslint-disable no-restricted-syntax -- plan IR values; emitted SQL is re-validated downstream */
    ir.filters = [
      ...ir.filters,
      { column: col, op, value: `(SELECT AVG(${col}) FROM ${ir.entity})` }
    ];
    /* eslint-enable no-restricted-syntax */
    if (ir.groupBy.length === 0 && (ir.intent === "avg_min_max" || ir.intent === "aggregate")) {
      ir.intent = "filter";
      ir.aggFn = null;
    }
    return;
  }
  if (EXISTS_PATTERN.test(question)) {
    const target =
      tables.find((t) => {
        const tn = t.name.toLowerCase();
        return tn !== ir.entity!.toLowerCase() && lower.includes(tn.slice(0, -1));
      })?.name ?? null;
    if (target) {
      const targetTable = tables.find((t) => t.name.toLowerCase() === target.toLowerCase());
      const fk = targetTable?.foreignKeys.find(
        (f) => f.referencesTable.toLowerCase() === ir.entity!.toLowerCase()
      );
      const onClause = fk
        ? `${target}.${fk.column} = ${ir.entity}.${fk.referencesColumn}`
        : `${target}.${singular(ir.entity!)}_id = ${ir.entity}.id`;
      const onParts = onClause.split(/\s*=\s*/).flatMap((s) => s.split("."));
      if (
        !isSafeIdentChain(target) ||
        !isSafeIdentChain(ir.entity!) ||
        !onParts.every(isSafeIdentChain)
      ) {
        return;
      }
      ir.subqueries = [
        { kind: "exists", table: target, description: `existence check against ${target}` }
      ];
      /* eslint-disable no-restricted-syntax -- plan IR value; emitted SQL is re-validated downstream */
      ir.filters = [
        ...ir.filters,
        {
          column: "_exists",
          op: "RAW",
          value: `EXISTS (SELECT 1 FROM ${target} WHERE ${onClause})`
        }
      ];
      /* eslint-enable no-restricted-syntax */
    }
  }
}

const LOCATION_COLUMN_RE = /city|location|address|town|region|state|country/i;
const LOCATION_VALUE_RE = /\b(?:in|from)\s+(?:the\s+)?([A-Z][A-Za-z' -]{1,40})/;

const COUNTRY_LEXICON = new Set([
  "india",
  "usa",
  "us",
  "uk",
  "united states",
  "united kingdom",
  "canada",
  "australia",
  "germany",
  "france",
  "japan",
  "china",
  "brazil",
  "mexico",
  "italy",
  "spain",
  "netherlands",
  "sweden",
  "norway",
  "denmark",
  "finland",
  "poland",
  "portugal",
  "ireland",
  "belgium",
  "austria",
  "switzerland",
  "singapore",
  "uae",
  "qatar",
  "saudi arabia",
  "south africa",
  "nigeria",
  "kenya",
  "egypt",
  "israel",
  "turkey",
  "russia",
  "ukraine",
  "argentina",
  "chile",
  "colombia",
  "peru",
  "new zealand",
  "south korea",
  "korea",
  "indonesia",
  "malaysia",
  "thailand",
  "vietnam",
  "philippines",
  "senegal",
  "bulgaria",
  "taiwan",
  "romania",
  "pakistan",
  "greece",
  "czechia",
  "czech republic",
  "hungary",
  "croatia",
  "serbia",
  "slovakia",
  "slovenia",
  "estonia",
  "latvia",
  "lithuania",
  "luxembourg",
  "malta",
  "cyprus",
  "iceland",
  "morocco",
  "tunisia",
  "algeria",
  "ghana",
  "ethiopia",
  "tanzania",
  "uganda",
  "rwanda",
  "cameroon",
  "ivory coast",
  "senegal",
  "bangladesh",
  "sri lanka",
  "nepal",
  "bhutan",
  "maldives",
  "myanmar",
  "cambodia",
  "laos",
  "brunei",
  "mongolia",
  "kazakhstan",
  "uzbekistan",
  "georgia",
  "armenia",
  "azerbaijan",
  "belarus",
  "moldova",
  "albania",
  "north macedonia",
  "bosnia",
  "montenegro",
  "kosovo",
  "bolivia",
  "paraguay",
  "uruguay",
  "ecuador",
  "venezuela",
  "costa rica",
  "panama",
  "guatemala",
  "honduras",
  "nicaragua",
  "el salvador",
  "jamaica",
  "trinidad",
  "bahamas",
  "barbados",
  "fiji",
  "papua",
  "saudi",
  "kuwait",
  "bahrain",
  "oman",
  "jordan",
  "lebanon",
  "iraq",
  "iran",
  "afghanistan",
  "syria",
  "yemen",
  "libya",
  "sudan",
  "somalia",
  "zimbabwe",
  "zambia",
  "mozambique",
  "botswana",
  "namibia",
  "mauritius",
  "seychelles",
  "malawi"
]);

const MONTH_NAMES = new Set([
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december"
]);

const NON_LOCATION_WORDS =
  /\b(?:department|division|team|group|company|branch|month|week|year|quarter|status|category|region code)\b/i;

function isPlausibleLocationValue(value: string, tables: readonly SchemaTable[]): boolean {
  const v = value.trim().toLowerCase();
  if (v.length < 2) return false;
  if (MONTH_NAMES.has(v)) return false;
  if (NON_LOCATION_WORDS.test(v)) return false;
  if (tables.some((t) => t.name.toLowerCase() === v || singular(t.name) === v)) return false;
  const tableTokens = new Set<string>();
  for (const t of tables) {
    const tn = t.name.toLowerCase();
    tableTokens.add(tn);
    tableTokens.add(tn.endsWith("s") ? tn.slice(0, -1) : `${tn}s`);
  }
  for (const tok of v.split(/[^a-z0-9]+/).filter(Boolean)) {
    if (tableTokens.has(tok)) return false;
  }
  return true;
}

function pickLocationColumn(
  table: SchemaTable,
  value: string
): SchemaTable["columns"][number] | null {
  const cols = table.columns.filter((c) => LOCATION_COLUMN_RE.test(c.name));
  if (cols.length === 0) return null;
  const isCountry = COUNTRY_LEXICON.has(value.trim().toLowerCase());
  if (isCountry) {
    const countryCol = cols.find((c) => /country|nation|state|region/i.test(c.name));
    if (countryCol) return countryCol;
  }
  const cityCol = cols.find((c) => /city|town|location/i.test(c.name) && !/country/i.test(c.name));
  return cityCol ?? cols[0] ?? null;
}

function resolveColumn(word: string, table: SchemaTable | undefined): string | null {
  if (!table) return null;
  const w = word.toLowerCase();
  const stems = [w, w.replace(/(ing|ed|d|s)$/i, ""), w + "e", w.replace(/s$/, "")];
  for (const stem of stems) {
    const hit = table.columns.find((c) => {
      const cn = c.name.toLowerCase();
      return cn === stem || cn.startsWith(stem) || stem.startsWith(cn);
    });
    if (hit) return hit.name;
  }
  return null;
}

function statusLikeColumn(table: SchemaTable | undefined): string | null {
  return (
    table?.columns.find((c) => /status|state|stage|type|category|kind/i.test(c.name))?.name ?? null
  );
}

function numericColumn(table: SchemaTable | undefined, hint?: RegExp): string | null {
  if (!table) return null;
  const nums = table.columns.filter((c) =>
    /int|numeric|real|decimal|float|double|money/i.test(c.type)
  );
  if (hint) {
    const hinted = nums.find((c) => hint.test(c.name));
    if (hinted) return hinted.name;
  }
  return nums.length === 1 ? nums[0]!.name : null;
}

function isStructuralFilterWord(
  word: string,
  ir: SemanticIR,
  tables: readonly SchemaTable[]
): boolean {
  const w = word.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (w.length < 2) return true;
  const stems = (name: string) => {
    const n = name.toLowerCase();
    return [n, n.replace(/s$/, ""), n.replace(/ies$/, "y")];
  };
  const matches = (name: string) =>
    stems(name).includes(w) || stems(name).some((s) => w.startsWith(s) && s.length >= 3);
  for (const t of tables) {
    if (matches(t.name)) return true;
    for (const c of t.columns) {
      if (matches(c.name)) return true;
    }
  }
  for (const g of ir.groupBy ?? []) {
    const base = g.split(".").pop() ?? g;
    if (matches(base)) return true;
  }
  if (ir.metric) {
    const base = ir.metric.split(".").pop() ?? ir.metric;
    if (matches(base)) return true;
  }
  return false;
}

function isGroupingCueValue(question: string, value: string): boolean {
  const v = value.toLowerCase().replace(/\s+/g, " ").trim();
  if (!v) return false;
  return new RegExp(
    `\\b(?:per|each|every|by|for|across|among)\\s+(?:the\\s+|their\\s+|its\\s+)?${escapeRegExp(v)}\\b`,
    "i"
  ).test(question);
}

function acceptSpeculativeValue(
  value: string | null,
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): string | null {
  if (!value) return null;
  const tokens = value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const tokenVariants = (t: string) => [t, t.replace(/s$/, ""), t.replace(/ies$/, "y")];
  const isBadToken = (t: string) =>
    tokenVariants(t).some(
      (v) => FILTER_LEAD_STOP.has(v) || FILTER_BAD_TOKENS.has(v) || FILTER_METRIC_WORDS.has(v)
    );
  if (tokens.some(isBadToken)) return null;
  if (tokens.length === 1) {
    const w = tokens[0]!;
    const variants = tokenVariants(w);
    const entityTable = ir.entity
      ? tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase())
      : undefined;
    const rejectWords = filterRejectWords(entityTable);
    if (variants.some((v) => rejectWords.has(v))) return null;
  }
  if (isStructuralFilterWord(value, ir, tables)) return null;
  if (isGroupingCueValue(question, value)) return null;
  return value;
}

function detectValueFilters(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (!ir.entity) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  if (!entityTable) return;
  const hasFilterOn = (col: string) => ir.filters.some((f) => f.column === col);
  const addFilter = (column: string, op: string, value: string, inferred = true) => {
    if (!hasFilterOn(column)) {
      ir.filters = [...ir.filters, { column, op, value, inferred }];
    }
  };

  const statusCol = statusLikeColumn(entityTable);
  const isCaseQuestion = CASE_PATTERN.test(question);
  if (statusCol && !hasFilterOn(statusCol) && !isCaseQuestion) {
    const neg = question.match(/\b(?:are\s+|is\s+)?not\s+['"]?([a-z_]+)['"]?/i);
    const pos = question.match(/\bstatus\s+(?:is\s+|of\s+|=\s*)?['"]?([a-z_]+)['"]?/i);
    const negVal = neg ? acceptSpeculativeValue(neg[1]!, ir, question, tables) : null;
    const posVal = pos ? acceptSpeculativeValue(pos[1]!, ir, question, tables) : null;
    const statusWord = question.match(
      /\b(shipped|delivered|pending|cancelled|canceled|completed|active|inactive|paid|unpaid|refunded|returned|open|closed|draft|published|archived|approved|rejected)\b/i
    );
    if (negVal && !/\bnot\s+(?:in|between|like|null)\b/i.test(question)) {
      addFilter(statusCol, "!=", `'${negVal}'`);
    } else if (posVal) {
      addFilter(statusCol, "=", `'${posVal}'`);
    } else if (statusWord) {
      const after = question.slice((statusWord.index ?? 0) + statusWord[0].length);
      const looksLikeColumn =
        /^\s*[_-]?\s*(?:date|time|at|on|day|month|year|period|amount|value|total|sum|count|number|price|cost|balance|quantity)\b/i.test(
          after
        ) || /^\s*[_-]\s*(?:date|time|at|on|day|month|year|period)\b/i.test(after);
      if (!looksLikeColumn) {
        addFilter(statusCol, "=", `'${statusWord[1]!.toLowerCase()}'`);
      }
    }
  }

  const ageMatch = question.match(/\b(?:older|elder|senior)\s+than\s+(\d+)/i);
  const youngMatch = question.match(/\b(?:younger|junior)\s+than\s+(\d+)/i);
  const underMatch = question.match(/\b(?:under|below|less than)\s+(\d+)\s*(?:years?|yrs?)?\b/i);
  const overMatch = question.match(
    /\b(?:over|above|more than|greater than)\s+(\d+)\s*(?:years?|yrs?)?\b/i
  );
  const ageCol = resolveColumn("age", entityTable) ?? numericColumn(entityTable, /age|year|old/i);
  if (ageCol && !hasFilterOn(ageCol)) {
    if (ageMatch) addFilter(ageCol, ">", ageMatch[1]!);
    else if (youngMatch) addFilter(ageCol, "<", youngMatch[1]!);
    else if (/\bage\b/i.test(question) && underMatch) addFilter(ageCol, "<", underMatch[1]!);
    else if (/\bage\b/i.test(question) && overMatch) addFilter(ageCol, ">", overMatch[1]!);
  }

  const between = question.match(
    new RegExp(
      `\\b([a-z_]+)\\s+between\\s+(${NUMERIC_TOKEN_SRC})\\s+and\\s+(${NUMERIC_TOKEN_SRC})`,
      "i"
    )
  );
  if (between) {
    const col = resolveColumn(between[1]!, entityTable) ?? numericColumn(entityTable);
    const lo = parseNumericToken(between[2]!);
    const hi = parseNumericToken(between[3]!);
    if (col && !hasFilterOn(col) && lo.kind === "ok" && hi.kind === "ok") {
      addFilter(col, "BETWEEN", `${lo.value} AND ${hi.value}`);
    }
  }

  const like = question.match(/\b([a-z_]+)\s+(?:is\s+)?like\s+'([^']+)'/i);
  if (like) {
    const col = resolveColumn(like[1]!, entityTable);
    if (col && !hasFilterOn(col)) addFilter(col, "LIKE", `'${like[2]}'`);
  }

  const multiLoc = question.match(
    /\b(?:in|from)\s+([A-Z][A-Za-z' -]{1,30}?)\s+or\s+([A-Z][A-Za-z' -]{1,30})/i
  );
  if (multiLoc) {
    const v1 = multiLoc[1]!.trim().replace(/[.?!]+$/, "");
    const v2 = multiLoc[2]!.trim().replace(/[.?!]+$/, "");
    if (isPlausibleLocationValue(v1, tables) && isPlausibleLocationValue(v2, tables)) {
      const locCol = pickLocationColumn(entityTable, v1);
      if (locCol && !hasFilterOn(locCol.name)) {
        addFilter(locCol.name, "IN", `('${v1.replace(/'/g, "''")}','${v2.replace(/'/g, "''")}')`);
      }
    }
  }
}

const DIMENSION_VALUE_RE =
  /\b(?:in|of|for|from|within|at|on|belonging to)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z' -]{0,30}?)\s+(departments?|divisions?|teams?|branches?|regions?|groups?|compan(?:y|ies)|organizations?|orgs?|units?)\b/gi;

const DIMENSION_NOUN_TABLE: Record<string, string> = {
  department: "departments",
  departments: "departments",
  division: "departments",
  divisions: "departments",
  team: "departments",
  teams: "departments",
  branch: "departments",
  branches: "departments",
  group: "departments",
  groups: "departments",
  unit: "departments",
  units: "departments",
  organization: "departments",
  organizations: "departments",
  org: "departments",
  orgs: "departments",
  company: "departments",
  companies: "departments"
};

const DIMENSION_VALUE_STOPWORDS = new Set([
  "each",
  "every",
  "the",
  "a",
  "an",
  "this",
  "that",
  "these",
  "those",
  "all",
  "any",
  "some",
  "no",
  "per",
  "by",
  "for",
  "in",
  "on",
  "at",
  "to",
  "of",
  "with",
  "without",
  "from",
  "as",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "can",
  "could",
  "should",
  "may",
  "might",
  "must",
  "not",
  "and",
  "or",
  "but",
  "if",
  "then",
  "else",
  "when",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "what",
  "how",
  "why",
  "their",
  "his",
  "her",
  "its",
  "our",
  "your",
  "my",
  "me",
  "him",
  "them",
  "us",
  "you",
  "he",
  "she",
  "it",
  "we",
  "they",
  "i",
  "same",
  "different",
  "certain",
  "specific",
  "other",
  "another",
  "such",
  "own",
  "very",
  "just",
  "also",
  "than",
  "then",
  "so",
  "too",
  "only",
  "even",
  "still",
  "already",
  "always",
  "never",
  "often"
]);

function isPlausibleDimensionValue(value: string): boolean {
  if (value.length < 2) return false;
  const lower = value.toLowerCase();
  if (MONTH_NAMES.has(lower)) return false;
  if (/^[A-Z]/.test(value)) return true;
  if (/\s/.test(value)) return false;
  return !DIMENSION_VALUE_STOPWORDS.has(lower);
}

function detectDimensionFilter(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (!ir.entity || CASE_PATTERN.test(question)) return;
  const re = new RegExp(DIMENSION_VALUE_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(question)) !== null) {
    re.lastIndex = m.index + 1;
    const value = m[1]!.trim().replace(/[.?!]+$/, "");
    const noun = m[2]!.toLowerCase();
    if (!isPlausibleDimensionValue(value)) continue;
    const nounTable = DIMENSION_NOUN_TABLE[noun] ?? noun;
    const parent = tables.find(
      (t) => t.name.toLowerCase() === nounTable || singular(t.name) === singular(nounTable)
    );
    if (!parent || parent.name.toLowerCase() === ir.entity!.toLowerCase()) continue;
    const { on, inferred } = findJoinCondition(ir.entity, parent.name, tables);
    if (inferred) continue;
    const nameCol = parent.columns.find((c) => /^(name|title|label)$/i.test(c.name));
    if (!nameCol) continue;
    const filterCol = `${parent.name}.${nameCol.name}`;
    if (ir.filters.some((f) => f.column === filterCol || f.column === nameCol.name)) continue;
    if (!ir.joins?.some((j) => j.table.toLowerCase() === parent.name.toLowerCase())) {
      /* eslint-disable no-restricted-syntax -- plan IR value; emitted SQL is re-validated downstream */
      ir.joins = [...(ir.joins ?? []), { table: parent.name, kind: "inner", on, inferred: false }];
      /* eslint-enable no-restricted-syntax */
    }
    ir.filters = [
      ...ir.filters,
      {
        column: filterCol,
        op: "=",
        value: `'${value.replace(/'/g, "''")}'`,
        inferred: true
      }
    ];
    return;
  }
}

function detectLocationFilter(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (!ir.entity || ir.filters.some((f) => f.inferred)) return;
  const m = question.match(LOCATION_VALUE_RE);
  if (!m) return;
  const value = m[1]!.trim().replace(/[.?!]+$/, "");
  if (!isPlausibleLocationValue(value, tables)) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  if (!entityTable) return;
  const col = pickLocationColumn(entityTable, value);
  if (!col) return;
  if (ir.filters.some((f) => f.column === col.name)) return;
  ir.filters = [
    ...ir.filters,
    { column: col.name, op: "=", value: `'${value.replace(/'/g, "''")}'`, inferred: true }
  ];
}

const ENUM_COLUMN_RE =
  /^(?:status|state|stage|type|kind|category|method|grade|semester|department|mode|channel|currency|priority|level|tier|segment|region|division|faculty|school|campus|season|semester|trimester|term)$/i;

const FILTER_LEAD_STOP = new Set([
  "in",
  "the",
  "a",
  "an",
  "of",
  "for",
  "with",
  "from",
  "at",
  "on",
  "by",
  "to",
  "is",
  "are",
  "was",
  "were",
  "and",
  "or",
  "but",
  "not",
  "no",
  "per",
  "vs",
  "into",
  "over",
  "under",
  "between",
  "their",
  "its",
  "his",
  "her",
  "our",
  "your",
  "my",
  "me",
  "them",
  "they",
  "we",
  "you",
  "he",
  "she",
  "it",
  "who",
  "whom",
  "whose",
  "which",
  "what",
  "how",
  "show",
  "list",
  "get",
  "find",
  "give",
  "all",
  "any",
  "some",
  "each",
  "every",
  "than",
  "then",
  "that",
  "this",
  "these",
  "those",
  "there",
  "here",
  "very",
  "just",
  "also",
  "only",
  "own",
  "same",
  "such",
  "more",
  "most",
  "less",
  "least",
  "few",
  "many",
  "much",
  "first",
  "last",
  "next",
  "previous",
  "current",
  "do",
  "does",
  "did",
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
  "during",
  "within",
  "about",
  "across"
]);

const FILTER_BAD_TOKENS = new Set([
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "how",
  "show",
  "list",
  "get",
  "find",
  "give",
  "count",
  "number",
  "total",
  "sum",
  "average",
  "avg",
  "min",
  "max",
  "top",
  "bottom",
  "highest",
  "lowest",
  "most",
  "least",
  "best",
  "worst",
  "rank",
  "order",
  "sort",
  "group",
  "having",
  "where",
  "when",
  "while",
  "if",
  "then",
  "else",
  "case",
  "when",
  "select",
  "from",
  "join",
  "left",
  "right",
  "inner",
  "outer",
  "union",
  "intersect",
  "except",
  "please",
  "want",
  "need",
  "like",
  "between",
  "null",
  "true",
  "false",
  "running",
  "moving",
  "rolling",
  "cumulative",
  "previous",
  "prior",
  "last",
  "next",
  "monthly",
  "weekly",
  "daily",
  "yearly",
  "annually",
  "annual",
  "lag",
  "lead",
  "revenue",
  "turnover",
  "payroll",
  "wage",
  "wages",
  "earning",
  "earnings",
  "spent",
  "spend",
  "spending",
  "purchase",
  "purchases",
  "gpa",
  "credits",
  "amount",
  "balance",
  "price",
  "cost",
  "value",
  "values",
  "quantity",
  "score",
  "rate",
  "rates",
  "ordered",
  "ordering",
  "sorted",
  "sorting",
  "descending",
  "ascending",
  "alphabetical",
  "asc",
  "desc",
  "ranked",
  "ranking",
  "arranged",
  "sequenced",
  "date",
  "dates",
  "time",
  "times",
  "year",
  "years",
  "month",
  "months",
  "day",
  "days",
  "week",
  "weeks",
  "quarter",
  "period",
  "timestamp",
  "cheapest",
  "costliest",
  "priciest",
  "largest",
  "smallest",
  "biggest",
  "maximum",
  "minimum",
  "greatest",
  "sales"
]);

const FILTER_METRIC_WORDS = new Set([
  "total",
  "sum",
  "count",
  "average",
  "avg",
  "min",
  "max",
  "amount",
  "balance",
  "price",
  "cost",
  "value",
  "quantity",
  "score",
  "rate",
  "revenue",
  "turnover",
  "payroll",
  "wage",
  "wages",
  "earning",
  "earnings",
  "spent",
  "spend",
  "spending",
  "purchase",
  "purchases",
  "gpa",
  "credits",
  "salary",
  "salaries",
  "budget"
]);

function cleanFilterValue(
  raw: string,
  tables: readonly SchemaTable[],
  rejectWords?: ReadonlySet<string>
): string | null {
  let v = raw.trim().replace(/^['"`]+|['"`.,;:!?]+$/g, "");
  v = v.replace(/['’]s\b/g, "");
  const tableWords = new Set<string>();
  for (const t of tables) {
    const tn = t.name.toLowerCase();
    tableWords.add(tn);
    if (tn.endsWith("s")) tableWords.add(tn.slice(0, -1));
  }
  const tokens = v.split(/\s+/).filter(Boolean);
  while (tokens.length > 0 && FILTER_LEAD_STOP.has(tokens[0]!.toLowerCase())) tokens.shift();
  while (tokens.length > 0 && FILTER_LEAD_STOP.has(tokens[tokens.length - 1]!.toLowerCase())) {
    tokens.pop();
  }
  const kept: string[] = [];
  for (const tok of tokens) {
    const tl = tok.toLowerCase().replace(/[^a-z0-9_]/g, "");
    const singular = tl.endsWith("s") && !tl.endsWith("ss") ? tl.slice(0, -1) : tl;
    if (
      tableWords.has(tl) ||
      tableWords.has(singular) ||
      FILTER_BAD_TOKENS.has(tl) ||
      FILTER_BAD_TOKENS.has(singular) ||
      FILTER_METRIC_WORDS.has(tl) ||
      FILTER_METRIC_WORDS.has(singular) ||
      rejectWords?.has(tl) ||
      rejectWords?.has(singular)
    ) {
      return null;
    }
    kept.push(tok);
  }
  v = kept.join(" ").trim();
  if (v.length < 2 || v.length > 60 || !/[a-zA-Z]/.test(v)) return null;
  return v;
}

function filterRejectWords(entityTable?: SchemaTable): Set<string> {
  const reject = new Set<string>();
  if (entityTable) {
    for (const c of entityTable.columns) {
      const cn = c.name.toLowerCase();
      reject.add(cn);
      reject.add(cn.replace(/s$/, ""));
      reject.add(cn.replace(/ies$/, "y"));
    }
  }
  return reject;
}

function cleanFilterSuffix(
  raw: string,
  tables: readonly SchemaTable[],
  entityTable?: SchemaTable
): string | null {
  const reject = filterRejectWords(entityTable);
  const words = raw.trim().split(/\s+/).filter(Boolean);
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    const cleaned = cleanFilterValue(words.slice(-n).join(" "), tables, reject);
    if (cleaned && !reject.has(cleaned.toLowerCase())) return cleaned;
  }
  return null;
}

function detectEnumFilters(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (!ir.entity || CASE_PATTERN.test(question)) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  if (!entityTable) return;
  const enums = entityTable.columns.filter((c) => ENUM_COLUMN_RE.test(c.name));
  if (enums.length === 0) return;
  const hasFilterOn = (col: string) => ir.filters.some((f) => f.column === col);
  const addFilter = (column: string, value: string) => {
    if (!hasFilterOn(column)) {
      ir.filters = [
        ...ir.filters,
        { column, op: "=", value: `'${value.replace(/'/g, "''")}'`, inferred: true }
      ];
    }
  };

  const entityNoun = entityTable.name.toLowerCase();
  const entitySingular = entityNoun.endsWith("s") ? entityNoun.slice(0, -1) : entityNoun;
  const rejectWords = filterRejectWords(entityTable);
  const clean = (raw: string) => cleanFilterValue(raw, tables, rejectWords);

  for (const col of enums) {
    if (hasFilterOn(col.name)) continue;
    const cn = escapeRegExp(col.name);
    let value: string | null = null;

    const quoted = question.match(
      new RegExp(`\\b${cn}\\b\\s*(?:=|is|of|:)?\\s*['"]([^'"]{1,60})['"]`, "i")
    );
    if (quoted?.[1]) {
      value = clean(quoted[1]);
    }
    if (!value) {
      const explicit = question.match(
        new RegExp(`\\b${cn}\\b\\s*(?:=|is|of|:)\\s*([A-Za-z0-9][A-Za-z0-9_ -]{0,50})`, "i")
      );
      if (explicit?.[1]) {
        value = clean(explicit[1]);
      }
    }
    if (!value) {
      const bare = question.match(
        new RegExp(`\\b${cn}\\b\\s+([A-Za-z_][A-Za-z0-9_]*)(?!\\s+\\d)\\b`, "i")
      );
      if (bare?.[1]) {
        const candidate = bare[1];
        const cl = candidate.toLowerCase().replace(/[^a-z0-9_]/g, "");
        const cs = cl.endsWith("s") && !cl.endsWith("ss") ? cl.slice(0, -1) : cl;
        if (
          !FILTER_LEAD_STOP.has(cl) &&
          !FILTER_BAD_TOKENS.has(cl) &&
          !FILTER_BAD_TOKENS.has(cs) &&
          !FILTER_METRIC_WORDS.has(cl) &&
          !FILTER_METRIC_WORDS.has(cs) &&
          !rejectWords.has(cl) &&
          !rejectWords.has(cs) &&
          acceptSpeculativeValue(candidate, ir, question, tables) !== null
        ) {
          value = candidate;
        }
      }
    }
    if (!value) {
      const valueFirst = new RegExp(`([A-Za-z][A-Za-z' -]{0,45}?)\\s+${cn}\\b`, "gi");
      let vm: RegExpExecArray | null;
      while ((vm = valueFirst.exec(question)) !== null) {
        valueFirst.lastIndex = vm.index + vm[0].length;
        const cleaned = clean(vm[1]!) ?? cleanFilterSuffix(vm[1]!, tables, entityTable);
        const accepted = cleaned ? acceptSpeculativeValue(cleaned, ir, question, tables) : null;
        if (accepted) {
          value = accepted;
          break;
        }
      }
    }
    if (!value && enums.length === 1) {
      const adj = new RegExp(
        `\\b([A-Za-z][A-Za-z' -]{0,40}?)\\s+(?:${escapeRegExp(entitySingular)}|${escapeRegExp(entityNoun)})\\b`,
        "gi"
      );
      let am: RegExpExecArray | null;
      while ((am = adj.exec(question)) !== null) {
        adj.lastIndex = am.index + am[0].length;
        const cleaned = clean(am[1]!) ?? cleanFilterSuffix(am[1]!, tables, entityTable);
        const accepted = cleaned ? acceptSpeculativeValue(cleaned, ir, question, tables) : null;
        if (accepted) {
          value = accepted;
          break;
        }
      }
    }
    if (value) addFilter(col.name, value);
  }
}

const GROUP_HAVING_RE =
  /\b([a-z_]+)\s+(?:with|have|has)\s+(more than|over|above|greater than|at least|fewer than|less than|below)\s+(\d+)\s+([a-z_]+s)\b/i;
const GROUP_HAVING_COUNT_RE =
  /\b([a-z_]+)(?:\s+names?)?\s+with\s+(?:an?\s+)?([a-z_]+)\s+count\s+(?:of\s+)?(more than|over|above|greater than|at least|fewer than|less than|below)\s+(\d+)/i;

function applyGroupHaving(
  ir: SemanticIR,
  tables: readonly SchemaTable[],
  parentWord: string,
  compWord: string,
  numStr: string,
  memberWord: string
): void {
  const parent = parentWord.toLowerCase();
  const member = memberWord.toLowerCase();
  const parentTable = tables.find(
    (t) => t.name.toLowerCase() === parent || singular(t.name) === parent
  );
  const memberTable = tables.find(
    (t) => t.name.toLowerCase() === member || singular(t.name) === member
  );
  if (!parentTable || !memberTable) return;
  const fk = memberTable.foreignKeys.find(
    (f) => f.referencesTable.toLowerCase() === parentTable.name.toLowerCase()
  );
  if (!fk) return;
  const op = /^(at least|more than|over|above|greater than)$/i.test(compWord!)
    ? compWord!.toLowerCase() === "at least"
      ? ">="
      : ">"
    : "<";
  ir.entity = memberTable.name;
  ir.intent = "group";
  ir.metric = null;
  ir.groupBy = [fk.column];
  ir.having = [{ column: "count", op, value: numStr }];
  ir.filters = ir.filters.filter((f) => f.column !== fk.column);
}

function detectGroupHavingThreshold(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  const m = question.match(GROUP_HAVING_RE);
  if (m) {
    applyGroupHaving(ir, tables, m[1]!, m[2]!, m[3]!, m[4]!);
    return;
  }
  const c = question.match(GROUP_HAVING_COUNT_RE);
  if (c) {
    applyGroupHaving(ir, tables, c[1]!, c[3]!, c[4]!, c[2]!);
  }
}

const CASE_PATTERN =
  /\bcase when\b|\bif\b.+\bthen\b|\botherwise\b|\bcategorize\b|\bbucket\b|\bband\b|\bsegment\b|\b(?:as|into)\s+[a-z][a-z-]*\s+for\s+[a-z]/i;

const BAND_NUM = `(${NUMERIC_TOKEN_SRC})`;
const BAND_RES: RegExp[] = [
  new RegExp(
    String.raw`([a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2})\s+(?:under|below|less than|up to|at most|no more than|<)\s*${BAND_NUM}`,
    "i"
  ),
  new RegExp(
    String.raw`([a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2})\s+(?:above|over|more than|greater than|>)\s*${BAND_NUM}`,
    "i"
  ),
  new RegExp(
    String.raw`([a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2})\s+(?:from|between)\s*${BAND_NUM}\s*(?:to|and|until|-)\s*${BAND_NUM}`,
    "i"
  )
];

/** Normalize a captured band number via the shared tokenizer (currency, grouping, scale). */
function bandNumeric(raw: string): string {
  const parsed = parseNumericToken(raw);
  return parsed.kind === "ok" ? String(parsed.value) : raw.replace(/,/g, "");
}

const ENUM_SEGMENT_RE = /([a-z][a-z-]*)\s+for\s+([^,;]+)/gi;

function detectCase(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.caseExprs && ir.caseExprs.length > 0) return;
  if (!CASE_PATTERN.test(question)) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  const mentionedNumeric = entityTable?.columns.find(
    (c) =>
      /int|numeric|real|decimal|float|double|money/i.test(c.type) &&
      wordRe(c.name.toLowerCase()).test(question.toLowerCase())
  )?.name;
  const metric =
    ir.metric ??
    mentionedNumeric ??
    (entityTable ? numericColumn(entityTable) : null) ??
    (entityTable ? statusLikeColumn(entityTable) : null) ??
    "value";

  const bands: Array<{ condition: string; thenValue: string }> = [];
  const bandNums = new Set<string>();
  const seenLabels = new Set<string>();
  for (const seg of question.split(/[,;]/)) {
    for (let bi = 0; bi < BAND_RES.length; bi++) {
      const bm = seg.match(BAND_RES[bi]!);
      if (!bm) continue;
      const label = bm[1]!.trim().split(/\s+/).pop()!.toLowerCase();
      if (seenLabels.has(label)) break;
      seenLabels.add(label);
      const a = bandNumeric(bm[2]!);
      bandNums.add(a);
      if (bm[3]) bandNums.add(bandNumeric(bm[3]));
      if (bi === 0) {
        const inclusive = /up to|at most|no more than/i.test(bm[0]!);
        bands.push({ condition: `${metric} ${inclusive ? "<=" : "<"} ${a}`, thenValue: label });
      } else if (bi === 1) {
        bands.push({ condition: `${metric} > ${a}`, thenValue: label });
      } else {
        const b = bandNumeric(bm[3]!);
        bands.push({
          condition: `${metric} >= ${a} AND ${metric} <= ${b}`,
          thenValue: label
        });
      }
      break;
    }
  }

  let caseColumn = metric;
  if (bands.length >= 2) {
    ir.caseExprs = bands;
  } else {
    const statusCol = entityTable ? statusLikeColumn(entityTable) : null;
    const col = statusCol ?? metric;
    caseColumn = col;
    const enumBands: Array<{ condition: string; thenValue: string }> = [];
    for (const em of question.matchAll(ENUM_SEGMENT_RE)) {
      const label = em[1]!.toLowerCase();
      const values = em[2]!
        .split(/\s+(?:or|and)\s+/i)
        .map((v) => v.trim().replace(/^['"]|['".]+$/g, ""))
        .filter((v) => v.length > 0 && /^[a-z][a-z-]*$/i.test(v) && v !== "or" && v !== "and");
      if (values.length === 0 || enumBands.some((b) => b.thenValue === label)) continue;
      const quoted = values.map((v) => `'${v.replace(/'/g, "''")}'`).join(",");
      enumBands.push({
        condition: values.length === 1 ? `${col} = ${quoted}` : `${col} IN (${quoted})`,
        thenValue: label
      });
    }
    if (enumBands.length >= 2) {
      ir.caseExprs = enumBands;
    } else {
      const num = question.match(/(\d[\d,]*)/);
      const threshold = num ? num[1]!.replace(/,/g, "") : "100000";
      ir.caseExprs = [
        { condition: `${metric} >= ${threshold}`, thenValue: "high" },
        { condition: `${metric} < ${threshold}`, thenValue: "low" }
      ];
    }
  }

  ir.filters = ir.filters.filter((f) => f.column !== caseColumn);
  if (bandNums.size > 0 && ir.having) {
    ir.having = ir.having.filter((h) => !bandNums.has(h.value.replace(/[,\s]/g, "")));
    if (ir.having.length === 0) ir.having = undefined;
  }

  if (/\b(?:count|per\s+\w+|each|every|band|categor|segment)/i.test(question)) {
    ir.groupBy = ["category"];
    ir.metric = null;
    ir.intent = "group";
  }
}

const EXTRA_AGG_STOP =
  /^(rows|records|entries|items|things|the|a|an|of|and|or|to|in|on|for|with|by|per|each|every|total|sum|average|count|number|how|many)$/i;
const EXTRA_AGG_OF_RE = /\b(?:number|count)\s+of\s+([a-z_]+)\b/i;
const EXTRA_AGG_NOUN_RE = /\b([a-z_]+)\s+(?:count|number)\b/gi;

const MULTI_AGG_RE =
  /\b(min(?:imum)?|max(?:imum)?)\s*(?:,|&|\band\b|\bplus\b)\s*(min(?:imum)?|max(?:imum)?)\b/i;

const COMPOSITE_RANK_RE =
  /\b(?:rank|ranks|ranking|ranked|leaderboard|dense\s+rank|row\s+number|runner-?up|second\s+(?:highest|best|top|largest|biggest))\b/i;
const COMPOSITE_TOP_RE = /\btop\s+(?:\d+|the\b|[a-z_]+s\b)|\b(?:best|worst)\s+[a-z_]+s\b/i;
const COMPOSITE_AGG_CUE_RE =
  /\b(?:total|sum|count|number of|average|avg|mean|combined|altogether|spent|spend|spending|revenue)\b/i;
const ANALYTICAL_WINDOW_FN_RE = /^(SUM|AVG|MIN|MAX|LAG|LEAD|FIRST_VALUE|LAST_VALUE|NTH_VALUE)$/;
const COMPOSITE_GROUP_CUE_RE = /\b(?:for\s+each|each|every|per)\s+[a-z]|group\s+by|within\s+each/i;
const COMPOSITE_DIM_RE =
  /\b(?:within|inside|in|for|per|each|every|by|across|among)\s+(?:each\s+|every\s+|the\s+|their\s+|its\s+|his\s+|her\s+|a\s+|an\s+)?([a-z_]+)/gi;
const COMPOSITE_SUBJECT_RE =
  /\b(?:rank|ranks|ranking|ranked|top|best|worst|highest|lowest)\s+(?:the\s+|a\s+|an\s+)?([a-z_]+)/i;
const COMPOSITE_THRESH_RE =
  /\b(?:more than|over|above|greater than|exceed(?:s|ing)?|at least|under|less than|below|fewer than)\s+(\d[\d,]*(?:\.\d+)?)/i;
const EXPLICIT_AGG_RE = /\b(SUM|COUNT|AVG|MIN|MAX)\s*\(\s*([a-z_.*]+)\s*\)/gi;

function isNumericType(type: string): boolean {
  return /int|numeric|real|decimal|float|double|money/i.test(type);
}

function tableNameForms(name: string): Set<string> {
  const n = name.toLowerCase();
  const s = singular(n);
  return new Set([n, s, `${s}s`, `${s}es`]);
}

function findTableByNoun(noun: string, tables: readonly SchemaTable[]): SchemaTable | null {
  const n = noun.toLowerCase();
  if (n.length < 2 || /^\d+$/.test(n)) return null;
  const forms = new Set([n, singular(n)]);
  for (const f of [...forms]) {
    forms.add(`${f}s`);
    forms.add(`${f}es`);
  }
  return (
    tables.find((t) => {
      const tf = tableNameForms(t.name);
      for (const f of forms) if (tf.has(f)) return true;
      return false;
    }) ?? null
  );
}

function findColumnInTable(noun: string, table: SchemaTable | undefined): string | null {
  if (!table) return null;
  const w = noun.toLowerCase();
  const stems = [w, w.replace(/(ing|ed|es|s)$/i, ""), `${w}e`];
  for (const stem of stems) {
    const hit = table.columns.find((c) => {
      const cn = c.name.toLowerCase();
      return cn === stem || cn.startsWith(stem) || stem.startsWith(cn);
    });
    if (hit) return hit.name;
  }
  return null;
}

function resolveDimAcrossTables(
  noun: string,
  tables: readonly SchemaTable[],
  preferNonTable?: string
): { table: string; column: string } | null {
  const matches: Array<{ table: string; column: string }> = [];
  for (const t of tables) {
    const col = findColumnInTable(noun, t);
    if (col) matches.push({ table: t.name, column: col });
  }
  if (matches.length === 0) return null;
  const preferred = matches.find((m) => m.table !== preferNonTable);
  return preferred ?? matches[0]!;
}

function pkOrNameColumn(table: SchemaTable): string {
  const pk =
    table.columns.find((c) => /^(id|.*_id)$/i.test(c.name) && c.name.toLowerCase() === "id") ??
    table.columns.find((c) => c.name.toLowerCase() === "id");
  if (pk) return pk.name;
  const nameish = table.columns.find((c) => /name|title|label/i.test(c.name));
  return (nameish ?? table.columns[0]!).name;
}

function resolveMetricAcross(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): { table: string; column: string } | null {
  if (ir.metric) {
    const base = ir.metric.split(".").pop()!;
    for (const t of tables) {
      const hit = t.columns.find(
        (c) => c.name === base || c.name === ir.metric || c.name === ir.metric!.split(".")[0]
      );
      if (hit && isNumericType(hit.type)) return { table: t.name, column: hit.name };
    }
  }
  const hinted = question
    .toLowerCase()
    .match(
      /\b(amount|total|spent|spend|revenue|price|cost|value|salary|balance|quantity|qty)\b/
    )?.[1];
  if (hinted) {
    const found = resolveDimAcrossTables(hinted, tables);
    if (found) {
      const tbl = tables.find((t) => t.name === found.table);
      const col = tbl?.columns.find((c) => c.name === found.column);
      if (col && isNumericType(col.type)) return found;
    }
  }
  for (const t of tables) {
    const nums = t.columns.filter((c) => isNumericType(c.type));
    if (nums.length === 1) return { table: t.name, column: nums[0]!.name };
  }
  return null;
}

function detectCompositeAnalytics(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (tables.length === 0) return;
  if (ir.groupBy.length > 0 || (ir.ctes?.length ?? 0) > 0) return;
  if (ir.analyticalCols && ir.analyticalCols.length > 0) return;
  const lower = question.toLowerCase();
  if ((ir.windows ?? []).some((w) => ANALYTICAL_WINDOW_FN_RE.test(w.fn))) return;
  const hasRank = hasWindowIntent(question) || COMPOSITE_RANK_RE.test(lower);
  const hasGroupCue = COMPOSITE_GROUP_CUE_RE.test(lower);
  if (!hasRank && !hasGroupCue) return;
  if (!COMPOSITE_AGG_CUE_RE.test(lower)) return;
  const rankCue = COMPOSITE_RANK_RE.test(lower) || COMPOSITE_TOP_RE.test(lower);
  if (!rankCue && !hasGroupCue) return;
  if (!ir.entity && !ir.metric) return;

  const metric = resolveMetricAcross(ir, question, tables);
  if (!metric) return;
  const metricQualified = `${metric.table}.${metric.column}`;
  const metricBase = metric.column;

  const explicitAggs: Array<{ fn: string; column?: string }> = [];
  for (const m of lower.matchAll(EXPLICIT_AGG_RE)) {
    const fn = m[1]!.toUpperCase();
    const rawCol = m[2]!.toLowerCase();
    let column: string | undefined;
    if (rawCol !== "*") {
      if (rawCol.includes(".")) {
        column = rawCol;
      } else {
        const owner = tables.find((t) =>
          t.columns.some((c) => c.name === rawCol || c.name === `${rawCol}s`)
        );
        column = owner ? `${owner.name}.${rawCol}` : metricQualified;
      }
    }
    const key = `${fn}:${column ?? "*"}`;
    if (!explicitAggs.some((e) => `${e.fn}:${e.column ?? "*"}` === key)) {
      explicitAggs.push({ fn, column });
    }
  }

  const hasTotalCue = /\b(?:total|sum|combined|altogether|spent|spend|spending|revenue)\b/.test(
    lower
  );
  const hasAvgCue = /\b(?:average|avg|mean)\b/.test(lower);
  const hasCountCue = /\b(?:number of|count of|how many|count)\b/.test(lower);
  let primaryFn: "SUM" | "AVG" | "COUNT" | "MIN" | "MAX" = "SUM";
  if (explicitAggs.length > 0) {
    const want = hasTotalCue ? "SUM" : hasAvgCue ? "AVG" : hasCountCue ? "COUNT" : null;
    const pick = (want ? explicitAggs.find((e) => e.fn === want) : undefined) ?? explicitAggs[0]!;
    primaryFn = pick.fn as "SUM" | "AVG" | "COUNT" | "MIN" | "MAX";
  } else if (hasAvgCue && !hasTotalCue) {
    primaryFn = "AVG";
  } else if (hasCountCue && !hasTotalCue && !hasAvgCue) {
    primaryFn = "COUNT";
  }
  const aggExprSql =
    primaryFn === "COUNT" ? "COUNT(*)" : primaryFn ? `${primaryFn}(${metricQualified})` : null;
  const aggAlias =
    primaryFn === "COUNT" && !metric
      ? "count"
      : primaryFn
        ? `${primaryFn.toLowerCase()}_${metricBase}`
        : null;

  const subject = lower.match(COMPOSITE_SUBJECT_RE)?.[1]?.toLowerCase() ?? null;
  const subjectTable = subject ? findTableByNoun(subject, tables) : null;
  if (subjectTable && subjectTable.name === metric.table) return;
  const dimMatches: string[] = [];
  for (const m of lower.matchAll(COMPOSITE_DIM_RE)) {
    const noun = m[1]!.toLowerCase();
    if (!/^\d+$/.test(noun) && noun.length >= 2) dimMatches.push(noun);
  }

  let partitionCol: string | null = null;
  for (const noun of dimMatches) {
    const dim = resolveDimAcrossTables(noun, tables, metric.table);
    if (!dim) continue;
    if (dim.table === metric.table && dim.column === metric.column) continue;
    partitionCol = `${dim.table}.${dim.column}`;
    break;
  }

  let groupCol: string | null = null;
  let entitySwitch: {
    entity: string;
    join: { table: string; kind: "inner" | "left" | "right" | "full"; on: string };
  } | null = null;
  if (subjectTable && subjectTable.name === ir.entity) {
    groupCol = `${subjectTable.name}.${pkOrNameColumn(subjectTable)}`;
  } else if (subjectTable) {
    const metricTbl = tables.find((t) => t.name === metric.table);
    const join = metricTbl ? findJoinCondition(subjectTable.name, metricTbl.name, tables) : null;
    const hasFk =
      !!join &&
      !join.inferred &&
      (subjectTable.foreignKeys.some(
        (f) => f.referencesTable.toLowerCase() === metric.table.toLowerCase()
      ) ||
        (metricTbl?.foreignKeys.some(
          (f) => f.referencesTable.toLowerCase() === subjectTable.name.toLowerCase()
        ) ??
          false));
    if (metricTbl && hasFk) {
      const kind = ir.joins?.find(
        (j) => j.table.toLowerCase() === metric.table.toLowerCase()
      )?.kind;
      entitySwitch = {
        entity: subjectTable.name,
        join: { table: metric.table, kind: kind ?? "inner", on: join!.on }
      };
      groupCol = `${subjectTable.name}.${pkOrNameColumn(subjectTable)}`;
    }
  }
  if (!groupCol && partitionCol) {
    const dimTableName = partitionCol.split(".")[0]!;
    const dimTable = tables.find((t) => t.name === dimTableName);
    const dimNoun = dimMatches.find((n) => {
      const d = resolveDimAcrossTables(n, tables, metric.table);
      return d && `${d.table}.${d.column}` === partitionCol;
    });
    groupCol =
      dimNoun && dimTable
        ? `${dimTable.name}.${findColumnInTable(dimNoun, dimTable) ?? partitionCol.split(".")[1]!}`
        : partitionCol;
  }
  if (!groupCol && !partitionCol) return;

  ir.aggFn = primaryFn;
  ir.metric = metricQualified;
  if (entitySwitch) {
    ir.entity = entitySwitch.entity;
    ir.joins = [entitySwitch.join];
  }
  if (groupCol) ir.groupBy = [groupCol];

  const thresh = lower.match(COMPOSITE_THRESH_RE);
  if (thresh) {
    const value = thresh[1]!.replace(/,/g, "");
    const op = /\b(?:at least|minimum of|no less than)\b/i.test(thresh[0]!)
      ? ">="
      : /\b(?:under|less than|below|fewer than)\b/i.test(thresh[0]!)
        ? "<"
        : ">";
    const havingColumn = aggExprSql ?? "COUNT(*)";
    const dup = (f: { column: string; op: string; value: string }) =>
      f.op === op &&
      Number(f.value.replace(/[,\s]/g, "")) === Number(value) &&
      (f.column === metric.column ||
        f.column === metricQualified ||
        f.column.endsWith(`.${metric.column}`) ||
        f.column === metricBase);
    ir.filters = (ir.filters ?? []).filter((f) => !dup(f));
    ir.having = [
      ...(ir.having ?? []).filter(
        (h) => !(h.op === op && Number(h.value.replace(/[,\s]/g, "")) === Number(value))
      ),
      { column: havingColumn, op, value }
    ];
  } else if (!ir.having?.length) {
    const existing = lower.match(/\b(?:exceeds?|more than|over|above|greater than)\s+(\d[\d,]*)/i);
    if (existing && aggExprSql) {
      ir.having = [{ column: aggExprSql, op: ">", value: existing[1]!.replace(/,/g, "") }];
      ir.filters = (ir.filters ?? []).filter(
        (f) =>
          !(
            (f.column === metric.column ||
              f.column === metricQualified ||
              f.column.endsWith(`.${metric.column}`)) &&
            Number(f.value.replace(/[,\s]/g, "")) === Number(existing[1]!.replace(/,/g, ""))
          )
      );
    }
  }

  if (explicitAggs.length > 0 || hasCountCue || hasAvgCue) {
    const extras: NonNullable<SemanticIR["extraAggs"]> = [];
    const seen = new Set<string>();
    const pushExtra = (fn: string, column?: string) => {
      const colBase = column?.split(".").pop();
      const alias =
        fn === "COUNT" && colBase && colBase !== "*"
          ? `${singular(colBase.replace(/_id$/, ""))}_count`
          : fn === "COUNT"
            ? "count"
            : `${fn.toLowerCase()}_${metricBase}`;
      if (seen.has(`${fn}:${alias}`)) return;
      if (aggAlias && alias === aggAlias) return;
      seen.add(`${fn}:${alias}`);
      extras.push({
        fn: fn as "COUNT" | "SUM" | "AVG" | "MIN" | "MAX",
        alias,
        column: column === "*" ? undefined : column
      });
    };
    for (const e of explicitAggs) {
      if (
        e.fn === primaryFn &&
        e.column &&
        (e.column === metricQualified || e.column.endsWith(`.${metricBase}`))
      )
        continue;
      pushExtra(e.fn, e.column);
    }
    if (hasCountCue && !extras.some((e) => e.fn === "COUNT") && primaryFn !== "COUNT") {
      pushExtra("COUNT", "*");
    }
    if (hasAvgCue && !extras.some((e) => e.fn === "AVG") && primaryFn !== "AVG" && metric) {
      pushExtra("AVG", metricQualified);
    }
    if (extras.length > 0) ir.extraAggs = extras;
  }

  const rankWin = (ir.windows ?? []).find((w) => /ROW_NUMBER|RANK|DENSE_RANK/.test(w.fn));
  const winOrder = aggExprSql ? `${aggExprSql} DESC` : `${metricQualified} DESC`;
  if (rankWin) {
    if (partitionCol) rankWin.partitionBy = [partitionCol];
    else if (!rankWin.partitionBy?.length && groupCol) rankWin.partitionBy = [groupCol];
    rankWin.orderBy = winOrder;
  } else if (rankCue && (partitionCol || groupCol)) {
    ir.windows = [
      ...(ir.windows ?? []),
      {
        fn: "ROW_NUMBER",
        alias: "rank",
        partitionBy: partitionCol ? [partitionCol] : groupCol ? [groupCol] : undefined,
        orderBy: winOrder
      }
    ];
  }

  if ((!ir.orderBy || ir.orderBy.length === 0) && (aggAlias || metric)) {
    ir.orderBy = [{ expr: aggAlias ?? metricQualified, direction: "desc" }];
  } else if (ir.orderBy && aggAlias && hasRank) {
    const first = ir.orderBy[0];
    if (first && !/sum|avg|count|min|max/i.test(first.expr)) {
      ir.orderBy = [{ expr: aggAlias, direction: "desc" }, ...ir.orderBy.slice(1)];
    }
  }

  ir.intent = "group";
  ir.sortDirection = "descending";
  ir.complexity = estimateComplexity(ir);
}

function detectExtraAggs(ir: SemanticIR, question: string): void {
  if (ir.extraAggs && ir.extraAggs.length > 0) return;
  const lower = question.toLowerCase();
  const mm = lower.match(MULTI_AGG_RE);
  if (mm && ir.metric && (ir.intent === "avg_min_max" || ir.intent === "aggregate")) {
    const wanted = new Set<string>();
    for (const g of [mm[1]!, mm[2]!]) wanted.add(g.startsWith("min") ? "MIN" : "MAX");
    const metricBase = ir.metric.split(".").pop() ?? ir.metric;
    const extras = [...wanted]
      .filter((fn) => fn !== ir.aggFn)
      .map((fn) => ({ fn: fn as "MIN" | "MAX", alias: `${fn.toLowerCase()}_${metricBase}` }));
    if (extras.length > 0) {
      ir.extraAggs = extras;
      return;
    }
  }
  if (ir.groupBy.length === 0) return;
  let noun = question.match(EXTRA_AGG_OF_RE)?.[1]?.toLowerCase() ?? null;
  if (!noun || EXTRA_AGG_STOP.test(noun)) {
    noun = null;
    for (const m of question.matchAll(EXTRA_AGG_NOUN_RE)) {
      const n = m[1]!.toLowerCase();
      if (!EXTRA_AGG_STOP.test(n)) {
        noun = n;
        break;
      }
    }
  }
  if (!noun) return;
  const alias = `${singular(noun)}_count`;
  if (alias === `${ir.aggFn?.toLowerCase() ?? ""}_${ir.metric ?? ""}`) return;
  ir.extraAggs = [{ fn: "COUNT", alias }];
}

function detectAggFn(ir: SemanticIR, question: string): void {
  if (ir.aggFn) return;
  if (ir.windows && ir.windows.length > 0) {
    ir.aggFn = null;
    return;
  }
  const lower = question.toLowerCase();
  if (/\b(?:total|sum|combined|altogether|how\s+much)\b/.test(lower)) ir.aggFn = "SUM";
  else if (/\b(?:payroll|wages|compensation|earnings)\b/.test(lower)) ir.aggFn = "SUM";
  else if (/\b(?:average|avg|mean)\b/.test(lower)) ir.aggFn = "AVG";
  else if (
    /\b(?:highest|maximum|max|peak|top)\b/.test(lower) &&
    !/\btop\s+\d/.test(lower) &&
    bareSortDirection(question) === null
  )
    ir.aggFn = "MAX";
  else if (
    /\b(?:lowest|minimum|min|bottom|least)\b/.test(lower) &&
    !/\bbottom\s+\d/.test(lower) &&
    bareSortDirection(question) === null
  )
    ir.aggFn = "MIN";
  else if (ir.intent === "count") ir.aggFn = "COUNT";
  else if (ir.intent === "avg_min_max") ir.aggFn = "AVG";
  if (ir.aggFn && ir.metric && ir.intent === "filter") {
    ir.intent = "aggregate";
  }
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12
};

const ALSO_SPLIT = /\band\s+also\b/i;
const CLAUSE_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "each",
  "every",
  "any",
  "some",
  "one",
  "placed",
  "place",
  "have",
  "has",
  "had",
  "with",
  "in",
  "on",
  "for",
  "to",
  "of",
  "and",
  "also",
  "which",
  "that",
  "who",
  "whom",
  "customers",
  "customer",
  "orders",
  "order",
  "show",
  "list",
  "get",
  "find",
  "all",
  "their",
  "its",
  "his",
  "her"
]);

function detectCorrelatedExists(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (!ir.entity || (ir.subqueries?.length ?? 0) > 0) return;
  const split = question.match(ALSO_SPLIT);
  if (!split || split.index === undefined) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  if (!entityTable) return;

  const before = question.slice(0, split.index);
  const after = question.slice(split.index + split[0].length);

  for (const t of tables) {
    if (t.name.toLowerCase() === ir.entity!.toLowerCase()) continue;
    const sing = singular(t.name);
    const singRe = new RegExp(`\\b${sing}\\b`, "i");
    if (!singRe.test(before) || !singRe.test(after)) continue;

    const fk =
      t.foreignKeys.find((f) => f.referencesTable.toLowerCase() === ir.entity!.toLowerCase()) ??
      t.foreignKeys[0];
    if (!fk) continue;
    const joinOn = `${t.name}.${fk.column} = ${entityTable.name}.${fk.referencesColumn}`;
    const joinParts = joinOn.split(/\s*=\s*/).flatMap((s) => s.split("."));
    if (
      !isSafeIdentChain(t.name) ||
      !isSafeIdentChain(entityTable.name) ||
      !joinParts.every(isSafeIdentChain)
    ) {
      continue;
    }

    const condsA = correlatedClauseConditions(t, before, sing);
    const condsB = correlatedClauseConditions(t, after, sing);
    if (condsA.length === 0 && condsB.length === 0) continue;

    /* eslint-disable no-restricted-syntax -- plan IR values; emitted SQL is re-validated downstream */
    const existsSql = (conds: string[]) =>
      `EXISTS (SELECT 1 FROM ${t.name} WHERE ${joinOn}${conds.length > 0 ? ` AND ${conds.join(" AND ")}` : ""})`;

    ir.subqueries = [
      { kind: "exists", table: t.name, description: `correlated check on ${t.name}` },
      { kind: "exists", table: t.name, description: `correlated check on ${t.name}` }
    ];
    ir.filters = [
      ...ir.filters,
      { column: "_exists", op: "RAW", value: existsSql(condsA) },
      { column: "_exists", op: "RAW", value: existsSql(condsB) }
    ];
    /* eslint-enable no-restricted-syntax */
    ir.dateRange = null;
    return;
  }
}

function correlatedClauseConditions(
  table: SchemaTable,
  clause: string,
  singularNoun: string
): string[] {
  const conds: string[] = [];
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

  const statusCol = table.columns.find((c) => /^(status|state|stage|condition)$/i.test(c.name));
  if (statusCol) {
    const adjRe = new RegExp(`\\b([a-z]+)\\s+${singularNoun}\\b`, "gi");
    for (const m of clause.matchAll(adjRe)) {
      const adj = m[1]!.toLowerCase();
      if (!CLAUSE_STOPWORDS.has(adj) && adj.length > 2) {
        if (isSafeIdentChain(`${table.name}.${statusCol.name}`)) {
          conds.push(`${table.name}.${statusCol.name} = ${q(adj)}`);
        }
        break;
      }
    }
  }

  const dateCol = table.columns.find(
    (c) => /date|time/i.test(c.type) || /(_at|_date|_time)$/i.test(c.name)
  )?.name;
  if (dateCol) {
    const monthMatch = clause.match(
      /\b(?:in|during|for)\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{4})?\b/i
    );
    if (monthMatch) {
      const month = MONTH_NAME_TO_NUM[monthMatch[1]!.toLowerCase()]!;
      const year = monthMatch[2] ?? clause.match(/(\d{4})/)?.[1] ?? null;
      if (year) {
        const lastDay = new Date(Number(year), month, 0).getDate();
        const mm = String(month).padStart(2, "0");
        if (isSafeIdentChain(`${table.name}.${dateCol}`)) {
          conds.push(
            `${table.name}.${dateCol} >= ${q(`${year}-${mm}-01`)}`,
            `${table.name}.${dateCol} <= ${q(`${year}-${mm}-${String(lastDay).padStart(2, "0")}`)}`
          );
        }
      }
    } else {
      const yearMatch = clause.match(/\b(?:in|during|for)\s+(\d{4})\b/);
      if (yearMatch && isSafeIdentChain(`${table.name}.${dateCol}`)) {
        conds.push(
          `${table.name}.${dateCol} >= ${q(`${yearMatch[1]}-01-01`)}`,
          `${table.name}.${dateCol} <= ${q(`${yearMatch[1]}-12-31`)}`
        );
      }
    }
  }
  return conds;
}

function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function monthAfter(y: number, m: number): string {
  return m === 12 ? isoDate(y + 1, 1, 1) : isoDate(y, m + 1, 1);
}

function monthBefore(y: number, m: number): string {
  return m === 1 ? isoDate(y - 1, 12, 31) : isoDate(y, m - 1, new Date(y, m - 1, 0).getDate());
}

function monthBounds(monthName: string, year: string): { start: string; end: string } | null {
  const m = MONTH_NAME_TO_NUM[monthName.toLowerCase()];
  if (!m) return null;
  const y = Number(year);
  return { start: isoDate(y, m, 1), end: isoDate(y, m, new Date(y, m, 0).getDate()) };
}

export interface ExplicitDateBounds {
  from: string | null;
  to: string | null;
}

export function parseExplicitDateBounds(question: string): ExplicitDateBounds | null {
  const between = question.match(
    /\bbetween\s+(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})\s+and\s+(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})\b/i
  );
  if (between) {
    const from = between[1]
      ? monthBounds(between[1], between[2]!)?.start
      : isoDate(Number(between[2]), 1, 1);
    const to = between[3]
      ? monthBounds(between[3], between[4]!)?.end
      : isoDate(Number(between[4]), 12, 31);
    if (from && to) return { from, to };
  }

  const after =
    question.match(
      /\b(?:after|since|following)\s+(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})\b/i
    ) ?? null;
  const before =
    question.match(
      /\b(?:before|until|prior\s+to|till)\s+(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})\b/i
    ) ?? null;
  if (!after && !before) return null;

  let from: string | null = null;
  if (after) {
    from = after[1]
      ? monthAfter(Number(after[2]), MONTH_NAME_TO_NUM[after[1].toLowerCase()]!)
      : isoDate(Number(after[2]) + 1, 1, 1);
  }
  let to: string | null = null;
  if (before) {
    to = before[1]
      ? monthBefore(Number(before[2]), MONTH_NAME_TO_NUM[before[1].toLowerCase()]!)
      : isoDate(Number(before[2]) - 1, 12, 31);
  }
  return { from, to };
}

export function findImpossibleDateRange(question: string): boolean {
  const b = parseExplicitDateBounds(question);
  return Boolean(b?.from && b?.to && b.from > b.to);
}

function detectDateRange(ir: SemanticIR, question: string, tables: readonly SchemaTable[]): void {
  if (ir.dateRange) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity?.toLowerCase());
  const schemaDateCol = entityTable?.columns.find(
    (c) => /date|time/i.test(c.type) || /(_at|_date|_time)$/i.test(c.name)
  )?.name;
  const col =
    schemaDateCol ??
    (ir.entity === "orders" ? "order_date" : ir.entity === "employees" ? "hire_date" : "date");

  const monthMatch = question.match(
    /\b(?:in|during|for)\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{4})?\b/i
  );
  if (monthMatch) {
    const month = MONTH_NAME_TO_NUM[monthMatch[1]!.toLowerCase()]!;
    const year = monthMatch[2] ?? question.match(/(\d{4})/)?.[1] ?? null;
    if (year) {
      const lastDay = new Date(Number(year), month, 0).getDate();
      ir.dateRange = {
        column: col,
        kind: "month",
        days: null,
        from: `${year}-${String(month).padStart(2, "0")}-01`,
        to: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`
      };
      return;
    }
  }

  const explicit = parseExplicitDateBounds(question);
  if (explicit && (explicit.from || explicit.to)) {
    ir.dateRange = {
      column: col,
      kind: null,
      days: null,
      from: explicit.from,
      to: explicit.to
    };
    return;
  }

  for (const p of DATE_PATTERNS) {
    if (!p.re.test(question)) continue;
    const yearMatch = question.match(/(\d{4})/);
    const year = yearMatch?.[1] ?? null;
    const daysMatch = question.match(/(\d+)\s+(days?|months?)/i);
    const capturedDays = daysMatch
      ? Number(daysMatch[1]) * (daysMatch[2]!.toLowerCase().startsWith("month") ? 30 : 1)
      : null;
    ir.dateRange = {
      column: col,
      kind: p.kind,
      days: p.kind === "past_days" ? (capturedDays ?? p.days ?? 30) : null,
      from:
        p.kind === "year" || p.kind === "after_year"
          ? `${year ?? "2020"}-01-01`
          : p.kind === "before_year"
            ? null
            : null,
      to:
        p.kind === "year"
          ? `${year ?? "2020"}-12-31`
          : p.kind === "before_year"
            ? `${year ?? "2020"}-01-01`
            : null
    };
    return;
  }
}

const TEMPORAL_GROUP_PATTERNS: Array<{
  re: RegExp;
  grain: "day" | "week" | "month" | "quarter" | "year";
}> = [
  {
    re: /\b(?:per|each|every|by)\s+month\b|\bmonth\s+by\s+month\b|\bmonthly\b/i,
    grain: "month"
  },
  {
    re: /\b(?:per|each|every|by)\s+year\b|\byear\s+by\s+year\b|\byearly\b|\bannually\b/i,
    grain: "year"
  },
  { re: /\b(?:per|each|every|by)\s+week\b|\bweekly\b/i, grain: "week" },
  { re: /\b(?:per|each|every|by)\s+quarter\b|\bquarterly\b/i, grain: "quarter" },
  { re: /\b(?:per|each|every|by)\s+day\b|\bdaily\b/i, grain: "day" }
];

function detectTemporalGroupBy(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[]
): void {
  if (ir.dateTrunc || (ir.ctes?.length ?? 0) > 0 || (ir.windows?.length ?? 0) > 0) return;
  if (hasWindowIntent(question)) return;
  const hit = TEMPORAL_GROUP_PATTERNS.find((p) => p.re.test(question));
  if (!hit || !ir.entity) return;
  const entityTable = tables.find((t) => t.name.toLowerCase() === ir.entity!.toLowerCase());
  if (!entityTable) return;
  const dateCol = entityTable.columns.find(
    (c) => /date|time/i.test(c.type) || /(_at|_date|_time)$/i.test(c.name)
  );
  if (!dateCol) return;
  ir.dateTrunc = { column: dateCol.name, grain: hit.grain };
  if (
    ["filter", "aggregate", "count", "avg_min_max", "top_n", "bottom_n", "distinct"].includes(
      ir.intent
    )
  ) {
    ir.intent = "group";
  }
}

export function enrichQueryPlan(
  ir: SemanticIR,
  question: string,
  tables: readonly SchemaTable[] = []
): SemanticIR {
  detectGroupHavingThreshold(ir, question, tables);
  detectJoins(ir, question, tables);
  detectJoinedGroupColumn(ir, question, tables);
  detectImplicitGroupBy(ir, question, tables);
  detectTemporalGroupBy(ir, question, tables);
  detectArgmaxGroup(ir, question, tables);
  promoteGroupByFkToName(ir, question, tables);
  detectValueFilters(ir, question, tables);
  detectLocationFilter(ir, question, tables);
  detectDimensionFilter(ir, question, tables);
  detectEnumFilters(ir, question, tables);
  detectHaving(ir, question, tables);
  detectOffset(ir, question);
  detectOrderBy(ir, question, tables);
  detectWindows(ir, question, tables);
  detectSetOps(ir, question);
  detectCase(ir, question, tables);
  detectDateRange(ir, question, tables);
  detectAggFn(ir, question);
  detectSubqueries(ir, question, tables);
  detectAnalytical(ir, question, tables);
  detectCtes(ir, question, tables);
  detectPresenceFilters(ir, question, tables);
  detectCorrelatedExists(ir, question, tables);
  detectCompositeAnalytics(ir, question, tables);
  detectExtraAggs(ir, question);
  if (ir.joins && ir.joins.length > 1) {
    const seen = new Set<string>();
    ir.joins = ir.joins.filter((j) => {
      const key = `${j.table.toLowerCase()}|${j.on}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  ir.complexity = estimateComplexity(ir);
  return ir;
}

export function estimateComplexity(ir: SemanticIR): "easy" | "medium" | "hard" | "expert" {
  let score = 0;
  if (ir.groupBy.length > 0) score += 2;
  const joinCount = ir.joins?.length ?? 0;
  if (joinCount > 0) score += joinCount === 1 ? 2 : 3;
  if ((ir.filters?.length ?? 0) > 1) score += 1;
  if (ir.having?.length || (ir.orderBy?.length ?? 0) > 1) score += 1;
  if (ir.subqueries?.length) score += 2;
  if (ir.caseExprs?.length) score += 2;
  if (ir.dateRange) score += 1;
  if (ir.windows?.length) score += 4;
  if (ir.setOps?.length) score += 4;
  if (ir.ctes?.length) score += 3;
  if (ir.analyticalCols?.length) score += 2;
  if ((ir.setOps?.length ?? 0) > 0 && (ir.subqueries?.length ?? 0) > 0) score += 1;
  if (score >= 6) return "expert";
  if (score >= 4) return "hard";
  if (score >= 2) return "medium";
  return "easy";
}
