/**
 * Sensitive-column name patterns from the product spec §10. Matching is
 * case-insensitive and checks whether the pattern appears as a whole word
 * or common substring within a column name (e.g. "user_password",
 * "apiKey", "ssn_number" should all match).
 *
 * This list flags columns to EXCLUDE FROM LLM CONTEXT BY DEFAULT and to
 * warn about in the UI. It does not block query generation or execution
 * outright — the user can override per-column (spec §10: "Do not block
 * every sensitive column automatically").
 */
export const SENSITIVE_COLUMN_PATTERNS: readonly string[] = [
  "password",
  "passwd",
  "token",
  "secret",
  "api_key",
  "apikey",
  "ssn",
  "aadhaar",
  "pan",
  "phone",
  "email",
  "address",
  "medical",
  "salary"
];
