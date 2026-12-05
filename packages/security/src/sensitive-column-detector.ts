import { SENSITIVE_COLUMN_PATTERNS } from "@querypilot/shared";

/**
 * Detects whether a column name matches one of the sensitive-name
 * patterns from docs/THREAT_MODEL.md T8 / product spec §10. Matching is
 * case-insensitive and tolerant of common separators (snake_case,
 * camelCase, kebab-case) so "user_password", "apiKey", and "SSN-number"
 * all match.
 */
export function isSensitiveColumnName(columnName: string): boolean {
  const normalized = columnName.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_COLUMN_PATTERNS.some((pattern) => {
    const normalizedPattern = pattern.toLowerCase().replace(/[^a-z0-9]/g, "");
    return normalized.includes(normalizedPattern);
  });
}

/** Returns the subset of the given column names considered sensitive. */
export function detectSensitiveColumns(columnNames: readonly string[]): string[] {
  return columnNames.filter(isSensitiveColumnName);
}
