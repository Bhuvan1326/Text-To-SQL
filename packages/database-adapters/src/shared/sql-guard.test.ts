import { describe, expect, it } from "vitest";

import { MultiStatementError, assertSingleStatement } from "./sql-guard.js";

describe("assertSingleStatement", () => {
  it("accepts a plain single statement", () => {
    expect(() => assertSingleStatement("SELECT * FROM orders")).not.toThrow();
  });

  it("accepts a single trailing semicolon", () => {
    expect(() => assertSingleStatement("SELECT * FROM orders;")).not.toThrow();
    expect(() => assertSingleStatement("SELECT * FROM orders;   ")).not.toThrow();
  });

  it("rejects stacked statements", () => {
    expect(() => assertSingleStatement("SELECT 1; DROP TABLE orders")).toThrow(MultiStatementError);
    expect(() => assertSingleStatement("SELECT 1; SELECT 2")).toThrow(MultiStatementError);
  });

  it("ignores semicolons inside string literals and quoted identifiers", () => {
    expect(() =>
      assertSingleStatement("SELECT * FROM t WHERE name = 'a;b' AND id = 1")
    ).not.toThrow();
    expect(() =>
      assertSingleStatement("SELECT \"weird;col\" FROM t WHERE x = 'it''s;ok'")
    ).not.toThrow();
  });

  it("ignores semicolons inside comments", () => {
    expect(() => assertSingleStatement("SELECT 1 -- trailing; comment\nFROM t")).not.toThrow();
    expect(() => assertSingleStatement("SELECT /* ; */ 1 FROM t")).not.toThrow();
  });

  it("rejects stacked statements hiding behind comments and literals", () => {
    expect(() =>
      assertSingleStatement("SELECT 1 /* ; */ ; DROP TABLE t")
    ).toThrow(MultiStatementError);
    expect(() =>
      assertSingleStatement("SELECT ';' ; DELETE FROM t")
    ).toThrow(MultiStatementError);
    expect(() =>
      assertSingleStatement("SELECT `a;b` FROM t; UPDATE t SET a=1")
    ).toThrow(MultiStatementError);
  });

  it("rejects statement-terminating semicolons in every position", () => {
    for (const q of [
      "; DROP TABLE t",
      "SELECT 1;; DELETE FROM t",
      "SELECT 1 ;\n; TRUNCATE t",
      "WITH x AS (SELECT 1) SELECT * FROM x; GRANT ALL ON t TO public"
    ]) {
      expect(() => assertSingleStatement(q)).toThrow(MultiStatementError);
    }
  });

  it("accepts complex single statements: CTEs, subqueries, unions, windows", () => {
    for (const q of [
      "WITH a AS (SELECT id FROM t) SELECT * FROM a JOIN b ON a.id = b.id",
      "SELECT * FROM t WHERE id IN (SELECT id FROM u WHERE x > 1)",
      "SELECT a FROM t UNION ALL SELECT a FROM u ORDER BY a",
      "SELECT ROW_NUMBER() OVER (PARTITION BY g ORDER BY s) FROM t",
      "SELECT CASE WHEN x IS NULL THEN 1 ELSE 0 END FROM t"
    ]) {
      expect(() => assertSingleStatement(q)).not.toThrow();
    }
  });

  it("handles nested/unterminated comment edge cases without false rejection", () => {
    // An unterminated block comment still counts as one statement — the
    // statement-count check is about semicolons, not comment validity (the
    // engine/driver rejects malformed SQL separately).
    expect(() => assertSingleStatement("SELECT 1 /* dangling")).not.toThrow();
    expect(() => assertSingleStatement("SELECT '--not-a-comment' FROM t")).not.toThrow();
  });
});
