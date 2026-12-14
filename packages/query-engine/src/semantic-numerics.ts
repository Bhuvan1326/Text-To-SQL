/**
 * Unified numeric literal tokenization.
 *
 * Single source of truth for parsing numbers out of natural-language
 * questions: currency symbols/prefixes, international and Indian digit
 * grouping, decimals, scale words (thousand/lakh/crore/million/billion and
 * Devanagari equivalents), and ambiguity detection.
 *
 * Safety rule: an ambiguous numeric expression is reported as `ambiguous`
 * so callers can ask for clarification — values are NEVER silently
 * truncated (no `split(",")[0]` style fallbacks). Trailing clause
 * separators (",", ".") are stripped BEFORE grouping validation, so
 * "₹50,000," resolves to 50000 while "1,234,56" stays ambiguous.
 */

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

/**
 * Map Devanagari digits to ASCII. Devanagari digits are single UTF-16 code
 * units, so the mapping is length-preserving and string offsets stay valid.
 */
export function normalizeNumericDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

export type NumericParse =
  | { kind: "ok"; value: number; raw: string; scaleWord: string | null }
  | { kind: "ambiguous"; raw: string }
  | { kind: "none" };

const CURRENCY_PREFIX_SRC = String.raw`(?:[₹$€£¥]\s*|(?:rs\.?|inr|usd|eur|gbp)\s*)?`;
// The body must END on a digit (or decimal), so a clause-separating comma
// after a grouped number ("₹50,000, sorted…") is never captured.
const NUMBER_BODY_SRC = String.raw`\d(?:[\d,]*\d)?(?:\.\d+)?`;
const SCALE_WORD_SRC = String.raw`(?:thousand|lakh|crore|million|billion|हज़ार|हजार|लाख|करोड़|करोड)`;
const SCALE_SUFFIX_SRC = String.raw`(?:\s+${SCALE_WORD_SRC}s?(?![a-zऀ-ॿ]))?`;

/** Regex source fragment matching one numeric token (currency + body + scale). */
export const NUMERIC_TOKEN_SRC = `${CURRENCY_PREFIX_SRC}${NUMBER_BODY_SRC}${SCALE_SUFFIX_SRC}`;

const NUMERIC_TOKEN_RE = new RegExp(NUMERIC_TOKEN_SRC, "gi");
const SCALE_TAIL_RE = new RegExp(`\\s+(${SCALE_WORD_SRC})s?$`, "i");
const CURRENCY_HEAD_RE = /^[₹$€£¥]\s*|^(?:rs\.?|inr|usd|eur|gbp)\s+/i;

/** English number words 0–20 usable as comparison literals ("below zero"). */
export const NUMERIC_WORD_VALUES: Record<string, number> = {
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

export const SCALE_MULTIPLIERS: Record<string, number> = {
  thousand: 1e3,
  lakh: 1e5,
  crore: 1e7,
  million: 1e6,
  billion: 1e9,
  हज़ार: 1e3,
  हजार: 1e3,
  लाख: 1e5,
  करोड़: 1e7
};

function scaleMultiplier(word: string | null): number {
  if (!word) return 1;
  const w = word.toLowerCase().replace(/s$/, "");
  return SCALE_MULTIPLIERS[w] ?? 1;
}

const WESTERN_GROUPED_RE = /^\d{1,3}(?:,\d{3})+$/;
const INDIAN_GROUPED_RE = /^\d{1,2}(?:,\d{2})*,\d{3}$/;
const PLAIN_DIGITS_RE = /^\d+$/;

/**
 * Validate the digit body of a numeric literal (no currency/scale).
 * Returns the numeric value, "ambiguous" for malformed grouping, or null
 * for non-numeric input.
 */
export function parseNumericBody(body: string): number | "ambiguous" | null {
  const trimmed = body.trim().replace(/[.,;:]+$/, "");
  if (!/^\d[\d,]*(?:\.\d+)?$/.test(trimmed)) return null;
  const dot = trimmed.indexOf(".");
  const intPart = dot === -1 ? trimmed : trimmed.slice(0, dot);
  const decPart = dot === -1 ? null : trimmed.slice(dot + 1);

  if (intPart.includes(",")) {
    const grouped = WESTERN_GROUPED_RE.test(intPart) || INDIAN_GROUPED_RE.test(intPart);
    if (!grouped) return "ambiguous";
  } else if (!PLAIN_DIGITS_RE.test(intPart)) {
    return null;
  }
  if (decPart !== null && !/^\d+$/.test(decPart)) return null;

  const digits = intPart.replace(/,/g, "");
  const n = Number(decPart === null ? digits : `${digits}.${decPart}`);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse a raw numeric literal string (as captured by NUMERIC_TOKEN_RE or a
 * looser caller regex). Returns ok/ambiguous/none — never truncates.
 */
export function parseNumericToken(raw: string): NumericParse {
  let text = raw.trim();
  if (!text) return { kind: "none" };
  text = text.replace(CURRENCY_HEAD_RE, "");

  let scaleWord: string | null = null;
  const scaleMatch = text.match(SCALE_TAIL_RE);
  if (scaleMatch && scaleMatch.index !== undefined) {
    scaleWord = scaleMatch[1]!;
    text = text.slice(0, scaleMatch.index).trim();
  }

  const body = parseNumericBody(text);
  if (body === "ambiguous") return { kind: "ambiguous", raw };
  if (body === null) return { kind: "none" };
  const value = body * scaleMultiplier(scaleWord);
  if (!Number.isFinite(value)) return { kind: "ambiguous", raw };
  return { kind: "ok", value, raw, scaleWord };
}

/** Loose numeric parse for SQL-side literals (digits, optional commas, decimal). */
export function parseSqlNumericLiteral(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export interface NumericTokenMatch {
  start: number;
  end: number;
  raw: string;
  parse: NumericParse;
}

/** Find every numeric token in text with positions. */
export function extractNumericTokens(text: string): NumericTokenMatch[] {
  const out: NumericTokenMatch[] = [];
  NUMERIC_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMERIC_TOKEN_RE.exec(text)) !== null) {
    const raw = m[0];
    if (!raw || !/\d/.test(raw)) continue;
    out.push({ start: m.index, end: m.index + raw.length, raw, parse: parseNumericToken(raw) });
    if (m[0].length === 0) NUMERIC_TOKEN_RE.lastIndex++;
  }
  return out;
}

/** First valid number in text (used for limits/top-N), or null. */
export function extractFirstNumber(text: string): number | null {
  for (const t of extractNumericTokens(text)) {
    if (t.parse.kind === "ok") return t.parse.value;
  }
  return null;
}

/** True when text contains a numeric token that failed grouping validation. */
export function hasAmbiguousNumeric(text: string): boolean {
  return extractNumericTokens(text).some((t) => t.parse.kind === "ambiguous");
}
