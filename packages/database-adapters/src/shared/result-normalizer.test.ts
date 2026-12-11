import { describe, expect, it } from "vitest";

import {
  enforceResultByteCap,
  mongoDocumentsToColumnsAndCells,
  normalizeValue,
  rowsToColumnsAndCells
} from "./result-normalizer.js";

describe("normalizeValue — temporal types", () => {
  const local = new Date(2024, 0, 15, 10, 30, 0);

  it("returns null for null/undefined", () => {
    expect(normalizeValue(null)).toBeNull();
    expect(normalizeValue(undefined)).toBeNull();
  });

  it("ISO-formats Dates when no type hint is given (mongo/UTC semantics)", () => {
    expect(normalizeValue(local)).toBe(local.toISOString());
  });

  it("ISO-formats tz-aware types (timestamptz, datetimeoffset)", () => {
    for (const t of ["timestamptz", "timestamp with time zone", "datetimeoffset"]) {
      expect(normalizeValue(local, t)).toBe(local.toISOString());
    }
  });

  it("keeps local wall time for DATE columns (pg date, mysql date)", () => {
    const midnight = new Date(2024, 0, 15);
    expect(normalizeValue(midnight, "date")).toBe("2024-01-15");
    expect(normalizeValue(midnight, "DATE")).toBe("2024-01-15");
  });

  it("keeps local wall time for timestamp-without-tz / datetime / datetime2", () => {
    for (const t of ["timestamp without time zone", "timestamp", "datetime", "datetime2"]) {
      expect(normalizeValue(local, t)).toBe("2024-01-15T10:30:00");
    }
  });

  it("includes milliseconds only when present", () => {
    const withMs = new Date(2024, 0, 15, 10, 30, 0, 250);
    expect(normalizeValue(withMs, "datetime2")).toBe("2024-01-15T10:30:00.250");
  });
});

describe("normalizeValue — numerics and binaries", () => {
  it("passes finite numbers through and nulls non-finite", () => {
    expect(normalizeValue(42)).toBe(42);
    expect(normalizeValue(3.14)).toBe(3.14);
    expect(normalizeValue(Number.NaN)).toBeNull();
    expect(normalizeValue(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("converts safe bigints to numbers and unsafe bigints to strings", () => {
    expect(normalizeValue(BigInt(42))).toBe(42);
    expect(normalizeValue(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toBe(
      String(BigInt(Number.MAX_SAFE_INTEGER) + 1n)
    );
  });

  it("encodes Buffer/Uint8Array as base64 $binary (pg bytea, mysql blobs)", () => {
    const buf = Buffer.from("hello");
    expect(normalizeValue(buf)).toEqual({ $binary: buf.toString("base64") });
    expect(normalizeValue(new Uint8Array([1, 2, 3]))).toEqual({
      $binary: Buffer.from([1, 2, 3]).toString("base64")
    });
  });

  it("stringifies driver Decimal/Decimal128 objects (pg numeric, mongo decimal)", () => {
    const fakeDecimal = { constructor: { name: "Decimal" }, toString: () => "123.45" };
    expect(normalizeValue(fakeDecimal)).toBe("123.45");
    const fakeDecimal128 = { constructor: { name: "Decimal128" }, toString: () => "9.99" };
    expect(normalizeValue(fakeDecimal128)).toBe("9.99");
  });

  it("hex-encodes ObjectId-like values via toHexString (mongodb)", () => {
    const fakeOid = { toHexString: () => "507f1f77bcf86cd799439011" };
    expect(normalizeValue(fakeOid)).toBe("507f1f77bcf86cd799439011");
  });
});

describe("normalizeValue — composite values", () => {
  it("recursively normalizes plain objects (mongo subdocuments, pg json)", () => {
    const doc = { a: 1, b: null, c: new Date(2024, 5, 1) };
    const out = normalizeValue(doc) as Record<string, unknown>;
    expect(out.a).toBe(1);
    expect(out.b).toBeNull();
    expect(out.c).toBe(new Date(2024, 5, 1).toISOString());
  });

  it("maps arrays element-wise", () => {
    expect(normalizeValue([1, "x", null])).toEqual([1, "x", null]);
  });

  it("falls back to String() for unrecognized object types", () => {
    const weird = { constructor: { name: "TimeSpan" }, toString: () => "01:02:03" };
    expect(normalizeValue(weird)).toBe("01:02:03");
  });

  it("passes strings, booleans through untouched", () => {
    expect(normalizeValue("Pune")).toBe("Pune");
    expect(normalizeValue(true)).toBe(true);
    expect(normalizeValue(false)).toBe(false);
  });
});

describe("rowsToColumnsAndCells — declared-type wiring", () => {
  it("uses declared column types as normalization hints", () => {
    const midnight = new Date(2024, 0, 15);
    const { columns, rows } = rowsToColumnsAndCells(
      [{ id: 1, d: midnight, ts: midnight }],
      [
        { name: "id", type: "integer" },
        { name: "d", type: "date" },
        { name: "ts", type: "timestamp with time zone" }
      ]
    );
    expect(rows[0]).toEqual([1, "2024-01-15", midnight.toISOString()]);
    expect(columns.map((c) => c.type)).toEqual(["integer", "date", "timestamp with time zone"]);
  });

  it("infers column types from first non-null value when undeclared", () => {
    const { columns } = rowsToColumnsAndCells([{ a: 1, b: 1.5, c: "x", d: null }]);
    expect(columns.map((c) => c.type)).toEqual(["integer", "real", "text", "unknown"]);
  });

  it("keeps mysql-style numeric strings as strings (decimalNumbers:false)", () => {
    const { rows } = rowsToColumnsAndCells(
      [{ price: "123.45", big: "9007199254740993" }],
      [
        { name: "price", type: "decimal" },
        { name: "big", type: "bigint" }
      ]
    );
    expect(rows[0]).toEqual(["123.45", "9007199254740993"]);
  });
});

describe("mongoDocumentsToColumnsAndCells", () => {
  it("unions keys across documents and infers field types", () => {
    const { columns, rows } = mongoDocumentsToColumnsAndCells([
      { _id: "s1", name: "Ada", age: 30, tags: ["a"] },
      { _id: "s2", name: "Bob", age: 41, extra: true }
    ]);
    expect(columns.map((c) => c.name)).toEqual(["_id", "name", "age", "tags", "extra"]);
    expect(rows[0]).toEqual(["s1", "Ada", 30, JSON.stringify(["a"]), null]);
    expect(rows[1]).toEqual(["s2", "Bob", 41, null, true]);
  });

  it("serializes nested objects as JSON and detects ISO-date strings", () => {
    const { columns } = mongoDocumentsToColumnsAndCells([
      { addr: { city: "Pune" }, ts: "2024-01-15T10:30:00.000Z" }
    ]);
    const types = Object.fromEntries(columns.map((c) => [c.name, c.type]));
    expect(types.addr).toBe("json");
    expect(types.ts).toBe("date");
  });
});

describe("enforceResultByteCap", () => {
  const mk = (n: number) => ({
    columns: [{ name: "v", type: "text" }],
    rows: Array.from({ length: n }, (_, i) => [`row-${i}-${"x".repeat(50)}`]),
    truncated: false
  });

  it("returns input untouched when under the cap", () => {
    const r = mk(3);
    expect(enforceResultByteCap(r, 1_000_000)).toBe(r);
  });

  it("truncates rows to fit the byte cap and flags truncated", () => {
    const r = mk(100);
    const out = enforceResultByteCap(r, 2_000);
    expect(out.truncated).toBe(true);
    expect(out.rows.length).toBeLessThan(100);
    expect(out.rows.length).toBeGreaterThan(0);
  });

  it("handles zero/undefined cap as unlimited", () => {
    const r = mk(5);
    expect(enforceResultByteCap(r, 0).rows).toHaveLength(5);
    expect(enforceResultByteCap(r, undefined).rows).toHaveLength(5);
  });
});
