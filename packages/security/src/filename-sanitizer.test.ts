import { describe, expect, it } from "vitest";

import {
  generateStorageFilename,
  isPathWithinRoot,
  sanitizeDisplayFilename
} from "./filename-sanitizer.js";

describe("generateStorageFilename", () => {
  it("never incorporates any client-supplied text, only the extension", () => {
    const name = generateStorageFilename("sqlite");
    expect(name).toMatch(/^[0-9a-f-]{36}\.sqlite$/);
  });

  it("sanitizes a malicious extension", () => {
    const name = generateStorageFilename("../../etc/passwd");
    expect(name).not.toContain("/");
    expect(name).not.toContain("..");
  });

  it("produces unique names across calls", () => {
    const a = generateStorageFilename("db");
    const b = generateStorageFilename("db");
    expect(a).not.toEqual(b);
  });
});

describe("sanitizeDisplayFilename", () => {
  it.each([
    ["../../etc/passwd", "passwd"],
    ["..\\..\\windows\\system32\\config", "config"],
    ["normal-file.sqlite", "normal-file.sqlite"],
    ["file\u0000withnull.csv", "filewithnull.csv"],
    ["../../../a/b/c.sql", "c.sql"]
  ])("sanitizes %s -> %s", (input, expected) => {
    expect(sanitizeDisplayFilename(input)).toBe(expected);
  });

  it("falls back to a default name when everything is stripped", () => {
    expect(sanitizeDisplayFilename("../../")).toBe("upload");
  });
});

describe("isPathWithinRoot", () => {
  it("accepts a path inside the root", () => {
    expect(isPathWithinRoot("session-123/file.sqlite", "/tmp/workspaces")).toBe(true);
  });

  it("rejects a traversal attempt", () => {
    expect(isPathWithinRoot("../../etc/passwd", "/tmp/workspaces")).toBe(false);
  });

  it("rejects an absolute path escape", () => {
    expect(isPathWithinRoot("/etc/passwd", "/tmp/workspaces")).toBe(false);
  });
});
