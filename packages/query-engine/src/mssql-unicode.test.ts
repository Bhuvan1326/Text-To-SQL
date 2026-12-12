import { describe, expect, it } from "vitest";

import { escapeMssqlUnicodeLiterals } from "./mock-llm-provider.js";

describe("escapeMssqlUnicodeLiterals", () => {
  it("prefixes non-ASCII literals with N", () => {
    expect(escapeMssqlUnicodeLiterals("name = '李明'")).toBe("name = N'李明'");
    expect(escapeMssqlUnicodeLiterals("city IN ('上海', '北京')")).toBe(
      "city IN (N'上海', N'北京')"
    );
    expect(escapeMssqlUnicodeLiterals("description LIKE 'Москва%'")).toBe(
      "description LIKE N'Москва%'"
    );
  });

  it("leaves ASCII literals unchanged", () => {
    expect(escapeMssqlUnicodeLiterals("type = 'credit'")).toBe("type = 'credit'");
    expect(escapeMssqlUnicodeLiterals("name <> 'Bob O''Brien'")).toBe(
      "name <> 'Bob O''Brien'"
    );
  });

  it("does not double-prefix existing N'...' literals", () => {
    expect(escapeMssqlUnicodeLiterals("name = N'李明'")).toBe("name = N'李明'");
    expect(escapeMssqlUnicodeLiterals("name = n'李明'")).toBe("name = n'李明'");
  });

  it("does not mistake apostrophes inside quoted identifiers for literals", () => {
    // 's" inside a "..." identifier must not open a fake literal that would
    // swallow the real '北京' literal that follows.
    const frag = `"it's" = '北京'`;
    const out = escapeMssqlUnicodeLiterals(frag);
    expect(out).toContain("N'北京'");
    expect(out).not.toContain("N's\"");
  });

  it("handles literals at fragment start and after operators", () => {
    expect(escapeMssqlUnicodeLiterals("'李明'")).toBe("N'李明'");
    expect(escapeMssqlUnicodeLiterals("amount>= 'Москва'")).toBe("amount>= N'Москва'");
  });
});
