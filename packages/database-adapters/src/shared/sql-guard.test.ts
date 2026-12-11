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
});
