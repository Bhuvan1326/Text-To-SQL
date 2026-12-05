import { describe, expect, it } from "vitest";

import { detectFileKind, validateUpload } from "./mime-verifier.js";

describe("detectFileKind", () => {
  it("detects a SQLite file by magic bytes regardless of extension", () => {
    const buf = Buffer.concat([Buffer.from("SQLite format 3\u0000", "binary"), Buffer.alloc(100)]);
    expect(detectFileKind(buf)).toBe("sqlite");
  });

  it("detects CSV content", () => {
    const buf = Buffer.from("id,name,salary\n1,Asha,90000\n2,Ravi,80000\n");
    expect(detectFileKind(buf)).toBe("csv");
  });

  it("detects a CREATE TABLE SQL file", () => {
    const buf = Buffer.from("CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);");
    expect(detectFileKind(buf)).toBe("sql");
  });

  it("detects JSON content", () => {
    const buf = Buffer.from('[{"id":1,"name":"Asha"}]');
    expect(detectFileKind(buf)).toBe("json");
  });

  it("refuses to classify a Windows PE executable renamed to .sqlite", () => {
    const buf = Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.alloc(100)]);
    expect(detectFileKind(buf)).toBe("unknown");
  });

  it("refuses to classify an ELF executable", () => {
    const buf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(100)]);
    expect(detectFileKind(buf)).toBe("unknown");
  });

  it("refuses to classify a ZIP-based file (e.g. disguised .docx/.jar) as CSV even if it has commas", () => {
    const buf = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("a,b,c\n1,2,3")]);
    expect(detectFileKind(buf)).toBe("unknown");
  });

  it("returns unknown for arbitrary binary noise", () => {
    const buf = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
    expect(detectFileKind(buf)).toBe("unknown");
  });
});

describe("validateUpload", () => {
  it("rejects empty files", () => {
    const result = validateUpload(Buffer.alloc(0), { maxSizeBytes: 1000, allowedKinds: ["csv"] });
    expect(result.ok).toBe(false);
  });

  it("rejects oversized files", () => {
    const buf = Buffer.from("id,name\n1,a\n");
    const result = validateUpload(buf, { maxSizeBytes: 5, allowedKinds: ["csv"] });
    expect(result.ok).toBe(false);
  });

  it("rejects a disallowed kind even if well-formed", () => {
    const buf = Buffer.from('{"a":1}');
    const result = validateUpload(buf, { maxSizeBytes: 1000, allowedKinds: ["csv"] });
    expect(result.ok).toBe(false);
    expect(result.kind).toBe("json");
  });

  it("accepts a well-formed, allowed, within-size-limit CSV", () => {
    const buf = Buffer.from("id,name\n1,a\n");
    const result = validateUpload(buf, { maxSizeBytes: 1000, allowedKinds: ["csv"] });
    expect(result.ok).toBe(true);
    expect(result.kind).toBe("csv");
  });
});
