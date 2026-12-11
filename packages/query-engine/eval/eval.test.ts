import { beforeAll, describe, expect, it } from "vitest";

import { EVAL_DATASET } from "./dataset.js";
import { formatEvalReport, runEval } from "./runner.js";
import type { EvalReport } from "./runner.js";

let report: EvalReport;

beforeAll(async () => {
  report = await runEval(EVAL_DATASET);
}, 120_000);

describe("NL-to-query evaluation suite", () => {
  it("covers all difficulty levels and modes", () => {
    const difficulties = new Set(EVAL_DATASET.map((c) => c.difficulty));
    expect(difficulties).toEqual(new Set(["easy", "medium", "hard", "expert"]));
    const modes = new Set(EVAL_DATASET.map((c) => c.mode));
    expect(modes.has("schema")).toBe(true);
    expect(modes.has("schema_free")).toBe(true);
    const mongo = EVAL_DATASET.filter((c) => c.mongo);
    expect(mongo.length).toBeGreaterThanOrEqual(5);
    const sqlDialects = new Set(
      EVAL_DATASET.filter((c) => !c.mongo).map((c) => c.dialect ?? "sqlite")
    );
    for (const d of ["postgresql", "mysql", "sqlite", "oracle", "mssql"]) {
      expect(sqlDialects.has(d as never)).toBe(true);
    }
  });

  it("meets the minimum structural accuracy threshold", () => {
    // eslint-disable-next-line no-console
    console.log(`\n${formatEvalReport(report)}\n`);
    expect(report.totalCases).toBe(EVAL_DATASET.length);
    expect(report.caseAccuracy).toBeGreaterThanOrEqual(0.7);
    for (const dim of [
      "syntax",
      "dialect",
      "aggregation",
      "join",
      "group_having",
      "window",
      "semantic"
    ]) {
      const s = report.byDimension[dim];
      if (s) expect(s.accuracy).toBeGreaterThanOrEqual(0.6);
    }
  });
});
