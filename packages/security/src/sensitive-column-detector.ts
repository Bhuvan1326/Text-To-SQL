import { SENSITIVE_COLUMN_PATTERNS } from "@text-to-sql/shared";

export function isSensitiveColumnName(columnName: string): boolean {
  const normalized = columnName.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_COLUMN_PATTERNS.some((pattern) => {
    const normalizedPattern = pattern.toLowerCase().replace(/[^a-z0-9]/g, "");
    return normalized.includes(normalizedPattern);
  });
}

export function detectSensitiveColumns(columnNames: readonly string[]): string[] {
  return columnNames.filter(isSensitiveColumnName);
}
