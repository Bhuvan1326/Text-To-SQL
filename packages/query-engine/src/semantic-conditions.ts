/**
 * Semantic condition extraction — turns natural-language comparison
 * clauses into structured (column, operator, value) conditions.
 *
 * This is the SINGLE implementation used by:
 *  - semantic-ir-builder (schema-provided AND schema-free IR construction)
 *  - semantic-validator (question↔SQL literal fidelity checks)
 *
 * It replaces the old single-comparison assumption (first comparison
 * keyword bound to the main metric) with per-comparison column binding,
 * unified comparison vocabulary, unified numeric tokenization, OR-detection
 * and ambiguity reporting.
 */

import {
  ENTITY_NOUNS,
  ENTITY_SYNONYMS,
  METRIC_SYNONYMS,
  QUESTION_STOPWORDS
} from "./semantic-lexicon.js";
import {
  normalizeNumericDigits,
  NUMERIC_TOKEN_SRC,
  NUMERIC_WORD_VALUES,
  parseNumericToken
} from "./semantic-numerics.js";

/** Minimal table shape needed for column resolution (SchemaTable-compatible). */
export interface ConditionTable {
  name: string;
  columns: ReadonlyArray<{ name: string }>;
}

export type ComparisonOp = ">" | ">=" | "<" | "<=" | "=" | "BETWEEN";

/* ------------------------------------------------------------------ */
/* Comparison phrase vocabulary (single source of truth)               */
/* ------------------------------------------------------------------ */

const COMPARISON_PHRASES: ReadonlyArray<readonly [string, ">" | ">=" | "<" | "<="]> = [
  ["greater than or equal to", ">="],
  ["less than or equal to", "<="],
  ["more than or equal to", ">="],
  ["no less than", ">="],
  ["not less than", ">="],
  ["no more than", "<="],
  ["not more than", "<="],
  ["at least", ">="],
  ["at most", "<="],
  ["greater than", ">"],
  ["more than", ">"],
  ["higher than", ">"],
  ["exceeds", ">"],
  ["exceeding", ">"],
  ["above", ">"],
  ["over", ">"],
  ["less than", "<"],
  ["fewer than", "<"],
  ["lower than", "<"],
  ["below", "<"],
  ["under", "<"],
  // Hindi / Marathi comparatives already supported by the keyword gates
  ["से अधिक", ">"],
  ["से ज्यादा", ">"],
  ["पेक्षा जास्त", ">"],
  ["पेक्षा अधिक", ">"],
  ["से कम", "<"],
  ["पेक्षा कमी", "<"]
];

// Longest phrases first so "greater than or equal to" wins over
// "greater than" inside the alternation. Boundaries use Unicode letter/
// number classes so Devanagari phrases ("से अधिक") match correctly —
// \b only understands ASCII word characters.
const CMP_BOUNDARY_L = String.raw`(?<![\p{L}\p{N}_])`;
const CMP_BOUNDARY_R = String.raw`(?![\p{L}\p{N}_])`;
const COMPARISON_RE = new RegExp(
  `${CMP_BOUNDARY_L}(${COMPARISON_PHRASES.map(([p]) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})${CMP_BOUNDARY_R}`,
  "giu"
);

const COMPARISON_OP: Record<string, ">" | ">=" | "<" | "<="> = Object.fromEntries(
  COMPARISON_PHRASES.map(([p, op]) => [p.toLowerCase(), op])
);

const FILLER_SRC = String.raw`(?:the\s+|a\s+|an\s+|of\s+|about\s+|around\s+|approximately\s+|roughly\s+|nearly\s+|almost\s+)?`;
// Number words ("below zero") are valid comparison literals but must NOT
// bind when followed by a scale word — "five hundred" is not 5.
const WORD_NUM_SRC = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?!\s+(?:hundred|thousand|lakh|crore|million|billion|हज़ार|हजार|लाख|करोड़|करोड))`;
const NUMBER_AFTER_CMP_RE = new RegExp(
  `^\\s+${FILLER_SRC}(${NUMERIC_TOKEN_SRC}|${WORD_NUM_SRC})\\b`,
  "iu"
);

/**
 * Direction of comparison language present in the text, regardless of
 * whether a numeric literal follows. Used for intent detection —
 * equivalent to the old ABOVE_KEYWORDS/BELOW_KEYWORDS containsAny checks
 * but covering the full comparison vocabulary.
 */
export function comparisonDirectionPresent(text: string): { above: boolean; below: boolean } {
  COMPARISON_RE.lastIndex = 0;
  let above = false;
  let below = false;
  const lower = text.toLowerCase();
  let m: RegExpExecArray | null;
  while ((m = COMPARISON_RE.exec(lower)) !== null) {
    const op = COMPARISON_OP[m[1]!.toLowerCase()];
    if (op === ">" || op === ">=") above = true;
    else if (op === "<" || op === "<=") below = true;
  }
  return { above, below };
}

/* ------------------------------------------------------------------ */
/* Cardinality / non-column contexts that must not become filters      */
/* ------------------------------------------------------------------ */

// "more than 3 employees", "over 30 days", "above 50 percent" express
// counts, durations or ratios — NOT column thresholds.
const CARDINALITY_NOUN_RE = new RegExp(
  String.raw`^\s+(?:employees?|orders?|customers?|clients?|buyers?|products?|items?|skus?|students?|pupils?|scholars?|courses?|classes?|subjects?|invoices?|bills?|payments?|transactions?|txns?|users?|accounts?|members?|departments?|divisions?|teams?|branches?|groups?|projects?|sales?|purchases?|bookings?|reservations?|tickets?|reviews?|posts?|comments?|tasks?|events?|ships?|flights?|cars?|houses?|jobs?|applications?|claims?|policies?|contracts?|vendors?|suppliers?|stores?|people|persons?|records?|rows?|entries?|enrollments?|registrations?|scholarships?|grants?|coupons?|deals?|promotions?|transfers?|deposits?|withdrawals?|years?|yrs?|months?|weeks?|days?|hours?|minutes?|times?|percent|percentage|ratings?|stars?|gpa|credits?|points?|marks?|scores?)\b`,
  "i"
);

/* ------------------------------------------------------------------ */
/* Raw extraction                                                      */
/* ------------------------------------------------------------------ */

export interface RawComparison {
  index: number;
  /** Offset just after the numeric token. */
  end: number;
  phrase: string;
  op: ">" | ">=" | "<" | "<=";
  value: number | null;
  valueRaw: string;
  ambiguous: boolean;
  /** True when an "or" separates this comparison from the previous one. */
  orJoined: boolean;
}

export interface RawBetween {
  index: number;
  end: number;
  lo: number | null;
  hi: number | null;
  loRaw: string;
  hiRaw: string;
  ambiguous: boolean;
}

export interface ExtractedComparisons {
  comparisons: RawComparison[];
  between: RawBetween[];
  orJoined: boolean;
  hasAmbiguousValue: boolean;
}

function isCardinalityContext(text: string, numEnd: number): boolean {
  return CARDINALITY_NOUN_RE.test(text.slice(numEnd, numEnd + 40));
}

/**
 * Extract every `<comparison phrase> <number>` from the question.
 * Comparisons followed by a cardinality noun ("more than 3 employees")
 * are skipped — they are handled by group/having detectors.
 */
export function extractNumericComparisons(question: string): ExtractedComparisons {
  // Devanagari digits are normalized 1:1 so all offsets stay valid.
  const lower = normalizeNumericDigits(question).toLowerCase();
  const comparisons: RawComparison[] = [];
  const between: RawBetween[] = [];
  let hasAmbiguousValue = false;

  COMPARISON_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = COMPARISON_RE.exec(lower)) !== null) {
    const phrase = m[1]!.toLowerCase();
    const op = COMPARISON_OP[phrase];
    if (!op) continue;
    const after = lower.slice(m.index + m[0].length);
    const numMatch = after.match(NUMBER_AFTER_CMP_RE);
    if (!numMatch || numMatch.index !== 0) continue;
    const numStart = m.index + m[0].length + numMatch[0].indexOf(numMatch[1]!);
    const numEnd = numStart + numMatch[1]!.length;
    // Skip cardinality contexts: "more than 3 employees", "over 30 days".
    if (isCardinalityContext(lower, numEnd)) continue;
    const parsed = parseNumericToken(numMatch[1]!);
    const wordValue = NUMERIC_WORD_VALUES[numMatch[1]!.toLowerCase()];
    if (parsed.kind === "ambiguous") hasAmbiguousValue = true;
    comparisons.push({
      index: m.index,
      end: numEnd,
      phrase,
      op,
      value: parsed.kind === "ok" ? parsed.value : (wordValue ?? null),
      valueRaw: numMatch[1]!,
      ambiguous: parsed.kind === "ambiguous",
      orJoined: false
    });
    COMPARISON_RE.lastIndex = numEnd;
  }

  const BETWEEN_RE = new RegExp(
    `\\bbetween\\s+(${NUMERIC_TOKEN_SRC})\\s+(?:and|to|until|-)\\s+(${NUMERIC_TOKEN_SRC})`,
    "gi"
  );
  BETWEEN_RE.lastIndex = 0;
  while ((m = BETWEEN_RE.exec(lower)) !== null) {
    const lo = parseNumericToken(m[1]!);
    const hi = parseNumericToken(m[2]!);
    if (lo.kind === "ambiguous" || hi.kind === "ambiguous") hasAmbiguousValue = true;
    between.push({
      index: m.index,
      end: m.index + m[0].length,
      lo: lo.kind === "ok" ? lo.value : null,
      hi: hi.kind === "ok" ? hi.value : null,
      loRaw: m[1]!,
      hiRaw: m[2]!,
      ambiguous: lo.kind === "ambiguous" || hi.kind === "ambiguous"
    });
  }

  // OR detection between consecutive conditions (comparisons + between).
  const all = [
    ...comparisons.map((c) => ({ s: c.index, e: c.end, ref: c as { orJoined: boolean } })),
    ...between.map((b) => ({ s: b.index, e: b.end, ref: b as unknown as { orJoined: boolean } }))
  ].sort((a, b) => a.s - b.s);
  let orJoined = false;
  for (let i = 1; i < all.length; i++) {
    const betweenText = lower.slice(all[i - 1]!.e, all[i]!.s);
    if (/\bor\b/i.test(betweenText)) {
      (all[i]!.ref as { orJoined: boolean }).orJoined = true;
      orJoined = true;
    }
  }
  for (const b of between) {
    const prev = comparisons.filter((c) => c.end <= b.index).pop();
    if (prev && /\bor\b/i.test(lower.slice(prev.end, b.index))) {
      (b as unknown as { orJoined: boolean }).orJoined = true;
      orJoined = true;
    }
  }

  return { comparisons, between, orJoined, hasAmbiguousValue };
}

/* ------------------------------------------------------------------ */
/* Bucket / band context                                               */
/* ------------------------------------------------------------------ */

const BUCKET_WORD_RE =
  /\b(?:bands?|buckets?|categor(?:y|ies|ize|ised|izing)|segments?|brackets?|tiers?)\b/i;

/**
 * True when the question describes value bucketing ("salary band: low
 * under 70000, high above 90000"). Its comparisons are CASE boundaries
 * owned by the band detectors — they are not row-level WHERE filters.
 * Requires at least two comparison units so single-threshold questions
 * that merely mention a band word are unaffected.
 */
export function isBucketComparisonContext(
  question: string,
  extracted: ExtractedComparisons
): boolean {
  return (
    BUCKET_WORD_RE.test(question) && extracted.comparisons.length + extracted.between.length >= 2
  );
}

/* ------------------------------------------------------------------ */
/* Column-hint extraction and resolution                               */
/* ------------------------------------------------------------------ */

const HINT_WINDOW = 120;
const HINT_MAX_TOKENS = 4;
const AUX_TOKENS = new Set([
  "is",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "be",
  "been",
  "being",
  "do",
  "does",
  "did",
  "of",
  "the",
  "a",
  "an",
  "s"
]);

function escapeRegExpLocal(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

let BOUNDARY_RE: RegExp | null = null;

/**
 * Clause boundaries: punctuation, numbers, and every question stopword /
 * auxiliary verb. A column hint can never cross one of these, which keeps
 * "...salary above 50000 and age more than 30" from leaking "50000" into
 * the second comparison's hint.
 */
function boundaryRe(): RegExp {
  if (!BOUNDARY_RE) {
    const words = [...QUESTION_STOPWORDS, ...AUX_TOKENS]
      .map(escapeRegExpLocal)
      .sort((a, b) => b.length - a.length)
      .join("|");
    BOUNDARY_RE = new RegExp(`[,;()\\[\\]{}"'!?]|\\.|\\b\\d[\\d.,]*\\b|\\b(?:${words})\\b`, "gi");
  }
  return BOUNDARY_RE;
}

/**
 * Return the noun phrase immediately preceding a comparison at `index` —
 * the text after the last clause boundary, cleaned of stopwords.
 */
export function hintBefore(question: string, index: number): string {
  const window = question.slice(Math.max(0, index - HINT_WINDOW), index);
  let cut = 0;
  const re = boundaryRe();
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(window)) !== null) cut = m.index + m[0].length;
  const tail = window.slice(cut);
  const tokens = tail
    .split(/\s+/)
    .filter(
      (t) =>
        t.length > 0 &&
        !QUESTION_STOPWORDS.has(t.toLowerCase()) &&
        !AUX_TOKENS.has(t.toLowerCase()) &&
        !/\d/.test(t)
    );
  return tokens.slice(-HINT_MAX_TOKENS).join(" ");
}

function wordVariants(word: string): string[] {
  const w = word.toLowerCase();
  const out = [w, w.replace(/_/g, " "), w.replace(/ /g, "_")];
  if (w.endsWith("ies") && w.length > 3) out.push(`${w.slice(0, -3)}y`);
  if (w.endsWith("es") && w.length > 2) out.push(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 1) out.push(w.slice(0, -1));
  return [...new Set(out)];
}

function candidatePhrases(hint: string): string[] {
  const tokens = hint
    .toLowerCase()
    .split(/[^a-z0-9_\u0900-\u097F]+/)
    .filter((t) => t.length > 0 && !QUESTION_STOPWORDS.has(t) && !AUX_TOKENS.has(t));
  // Suffixes only, shortest first: the word nearest the comparison is the
  // most likely column ("performance bonus" → "bonus"), while longer
  // suffixes still allow multi-word column names ("order total").
  const out: string[] = [];
  for (let len = 1; len <= tokens.length; len++) {
    out.push(tokens.slice(tokens.length - len).join(" "));
  }
  return out;
}

function pluralForms(word: string): string[] {
  const w = word.toLowerCase();
  const out = [w];
  if (w.endsWith("y") && !/[aeiou]y$/.test(w)) out.push(`${w.slice(0, -1)}ies`);
  if (w.endsWith("s") && !w.endsWith("ss")) {
    out.push(w.slice(0, -1));
    out.push(`${w}es`);
  } else {
    out.push(`${w}s`);
  }
  return [...new Set(out)];
}

function columnMatchesName(colName: string, candidate: string): boolean {
  const cn = colName.toLowerCase();
  const cc = candidate.toLowerCase().replace(/_/g, " ");
  const cnSpaced = cn.replace(/_/g, " ");
  for (const form of pluralForms(cc)) {
    if (cnSpaced === form || cn === form.replace(/ /g, "_")) return true;
  }
  return false;
}

/** Canonical metric name for a candidate word/phrase, or null. */
export function metricSynonymCanonical(candidate: string): string | null {
  const c = candidate.toLowerCase();
  for (const [canonical, synonyms] of Object.entries(METRIC_SYNONYMS)) {
    if (canonical === c || synonyms.some((s) => s.toLowerCase() === c)) return canonical;
  }
  return null;
}

export type ColumnResolution =
  | { kind: "column"; column: string }
  | { kind: "entity" }
  | { kind: "unresolved"; word: string }
  | { kind: "empty" };

/**
 * Resolve a comparison column hint to a schema column (or an inferred
 * identifier in schema-free mode).
 */
export function resolveComparisonColumn(
  hint: string,
  table: ConditionTable | null,
  opts: { schemaFree?: boolean } = {}
): ColumnResolution {
  const phrases = candidatePhrases(hint);
  if (phrases.length === 0) return { kind: "empty" };

  let entityHit = false;
  let unresolved: string | null = null;

  for (const phrase of phrases) {
    const variants = wordVariants(phrase);
    const isEntity = variants.some((v) => ENTITY_NOUNS.has(v) || v in ENTITY_SYNONYMS);
    if (isEntity) {
      entityHit = true;
      continue;
    }

    if (table) {
      // 1. Direct column-name match (incl. plural/space/underscore variants).
      const direct = table.columns.find((c) => variants.some((v) => columnMatchesName(c.name, v)));
      if (direct) return { kind: "column", column: direct.name };

      // 2. Metric-synonym → canonical → column (exact or prefix/suffix match
      //    so "spent"→total→"total_spent" works).
      const canonical = metricSynonymCanonical(phrase);
      if (canonical) {
        const col = table.columns.find(
          (c) =>
            c.name.toLowerCase() === canonical ||
            c.name.toLowerCase().startsWith(`${canonical}_`) ||
            c.name.toLowerCase().endsWith(`_${canonical}`)
        );
        if (col) return { kind: "column", column: col.name };
      }

      // 3. Stem match (ported from plan-enricher resolveColumn).
      const w = phrase.toLowerCase().replace(/ /g, "_");
      const stems = [w, w.replace(/(ing|ed|d|s)$/i, ""), `${w}e`, w.replace(/s$/, "")];
      for (const stem of stems) {
        const hit = table.columns.find((c) => {
          const cn = c.name.toLowerCase();
          return cn === stem || cn.startsWith(stem) || stem.startsWith(cn);
        });
        if (hit) return { kind: "column", column: hit.name };
      }

      // 4. The entity table's own name ("Show orders above 50000") is
      //    entity context — fall back to the implied metric like other
      //    entity nouns instead of reporting an unresolvable column.
      const tableNameVariants = wordVariants(table.name);
      if (variants.some((v) => tableNameVariants.includes(v))) {
        entityHit = true;
        continue;
      }

      if (unresolved === null) unresolved = phrase;
      continue;
    }

    // Schema-free: canonical metric names become inferred identifiers;
    // any other concrete word becomes an inferred column name (the
    // schema-free path is explicitly speculative and lists assumptions).
    const canonical = metricSynonymCanonical(phrase);
    if (canonical) return { kind: "column", column: canonical };
    if (opts.schemaFree) {
      const sanitized = phrase.replace(/[^a-z0-9_\u0900-\u097F]+/gi, "_").replace(/^_+|_+$/g, "");
      if (sanitized) return { kind: "column", column: sanitized };
    }
    if (unresolved === null) unresolved = phrase;
  }

  if (entityHit) return { kind: "entity" };
  if (unresolved !== null) return { kind: "unresolved", word: unresolved };
  return { kind: "empty" };
}

/* ------------------------------------------------------------------ */
/* Unified question-condition model (used by the validator)            */
/* ------------------------------------------------------------------ */

export interface QuestionCondition {
  /** Resolved column name or inferred identifier. */
  column: string;
  op: ComparisonOp;
  /** Numeric value for scalar comparisons. */
  numValue?: number;
  /** Inclusive bounds for BETWEEN. */
  rangeLo?: number;
  rangeHi?: number;
  /** True when joined to the previous condition by "or". */
  orJoined: boolean;
}

export interface QuestionConditions {
  conditions: QuestionCondition[];
  orJoined: boolean;
  hasAmbiguousNumeric: boolean;
  /** Column hints that could not be resolved (skipped, not guessed). */
  unresolvedHints: string[];
}

/**
 * Extract all verifiable numeric conditions from a question.
 * `tables` may be null/empty for schema-free mode; `impliedColumn` is the
 * plan's metric used for entity/empty hints (builder's impliedMetric or
 * validator's plan.metric).
 */
export function extractQuestionConditions(
  question: string,
  tables: readonly ConditionTable[] | null,
  opts: { impliedColumn?: string | null; entityTable?: ConditionTable | null } = {}
): QuestionConditions {
  const { comparisons, between, orJoined, hasAmbiguousValue } = extractNumericComparisons(question);
  const schemaFree = !tables || tables.length === 0;
  const conditions: QuestionCondition[] = [];
  const unresolvedHints: string[] = [];
  const entityTable = opts.entityTable ?? null;

  const applyResolution = (
    hint: string,
    fallbackColumn: string | null
  ): { column: string | null; unresolved: string | null } => {
    const res = resolveComparisonColumn(hint, entityTable ?? null, { schemaFree });
    if (res.kind === "column") return { column: res.column, unresolved: null };
    if (res.kind === "entity" || res.kind === "empty") {
      return { column: fallbackColumn ?? null, unresolved: null };
    }
    if (res.kind === "unresolved") return { column: null, unresolved: res.word };
    return { column: fallbackColumn ?? null, unresolved: null };
  };

  for (const c of comparisons) {
    if (c.value === null || c.ambiguous) continue;
    const hint = hintBefore(question, c.index);
    const { column, unresolved } = applyResolution(hint, opts.impliedColumn ?? null);
    if (unresolved) {
      unresolvedHints.push(unresolved);
      continue;
    }
    if (!column) continue;
    conditions.push({
      column,
      op: c.op,
      numValue: c.value,
      orJoined: c.orJoined
    });
  }

  for (const b of between) {
    if (b.lo === null || b.hi === null || b.ambiguous) continue;
    const hint = hintBefore(question, b.index);
    const { column, unresolved } = applyResolution(hint, opts.impliedColumn ?? null);
    if (unresolved) {
      unresolvedHints.push(unresolved);
      continue;
    }
    if (!column) continue;
    conditions.push({
      column,
      op: "BETWEEN",
      rangeLo: b.lo,
      rangeHi: b.hi,
      orJoined: (b as unknown as { orJoined?: boolean }).orJoined ?? false
    });
  }

  return { conditions, orJoined, hasAmbiguousNumeric: hasAmbiguousValue, unresolvedHints };
}
