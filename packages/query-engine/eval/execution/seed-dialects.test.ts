import { describe, expect, it } from "vitest";

import { buildSeedStatements } from "./seed-dialects.js";

describe("buildSeedStatements — mssql unicode literals", () => {
  it("emits N'...' string literals for mssql", () => {
    const { dml } = buildSeedStatements("mssql", "university");
    const stringInserts = dml.filter((s) => /VALUES \(/.test(s) && /'/.test(s));
    expect(stringInserts.length).toBeGreaterThan(0);
    for (const stmt of stringInserts) {
      // Non-ASCII literals must be N'...'-prefixed so they survive the T-SQL
      // code page; ASCII literals (incl. dates) may stay plain '...'.
      const literals = [...stmt.matchAll(/'((?:[^']|'')*)'/g)];
      for (const m of literals) {
        const inner = m[1]!;
        if (/[^\x00-\x7F]/.test(inner)) {
          expect(stmt[m.index! - 1]).toBe("N");
        }
      }
    }
    // Spot-check: university seed contains non-ASCII names.
    expect(dml.some((s) => /N'[^']*[^\x00-\x7F]/.test(s))).toBe(true);
  });

  it("does not emit N'...' for other dialects", () => {
    for (const d of ["postgresql", "mysql", "oracle", "sqlite"] as const) {
      const { dml } = buildSeedStatements(d, "hr");
      expect(dml.some((s) => /N'/.test(s))).toBe(false);
    }
  });
});
