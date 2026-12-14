import { describe, expect, it } from "vitest";

import {
  formatExecReport,
  runExecEval
} from "../../packages/query-engine/eval/execution/runner.js";
import { EXEC_CASES } from "../../packages/query-engine/eval/execution/exec-cases.js";

describe("execution-based NL-to-query eval", () => {
  it(
    "generated queries return expected results on seeded databases",
    { timeout: 300_000 },
    async () => {
      // The rw-* real-world suite intentionally contains cases beyond the mock
      // provider's template capabilities (window functions, CTEs, conditional
      // aggregation). It is measured separately via eval/live-eval.ts; this
      // gate asserts the curated regression dataset stays at 100%.
      const curatedCases = EXEC_CASES.filter((c) => !c.id.startsWith("rw-"));
      const report = await runExecEval({ cases: curatedCases });
      console.log("\n" + formatExecReport(report));

      const available = report.dialects.filter((d) => d.available);
      expect(available.length).toBeGreaterThan(0);
      const sqlite = report.dialects.find((d) => d.dialect === "sqlite");
      expect(sqlite?.available).toBe(true);
      expect(sqlite!.accuracy).toBe(1);

      for (const d of available.filter((x) => x.dialect !== "sqlite")) {
        console.log(
          `  [exec-eval] ${d.dialect}: ${(d.accuracy * 100).toFixed(0)}% (${d.passedCases}/${d.totalCases})`
        );
      }
    }
  );
});
