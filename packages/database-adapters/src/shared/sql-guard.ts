function stripSqlNoise(query: string): string {
  return query
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/`(?:[^`]|``)*`/g, "``")
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
}

export class MultiStatementError extends Error {
  constructor() {
    super("Multiple SQL statements are not allowed in read-only execution.");
    this.name = "MultiStatementError";
  }
}

export function assertSingleStatement(query: string): void {
  const stripped = stripSqlNoise(query);
  const semi = stripped.indexOf(";");
  if (semi !== -1 && stripped.slice(semi + 1).trim().length > 0) {
    throw new MultiStatementError();
  }
}
