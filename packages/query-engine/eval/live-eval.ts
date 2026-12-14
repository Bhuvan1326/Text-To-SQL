/* eslint-disable no-console -- CLI tooling: stdout is the output channel */

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ExecDialectConfig } from "./execution/seed-dialects.js";
import { resolveEvalProvider } from "./provider-factory.js";
import { writeReportArtifacts, writeStructuralReportArtifacts } from "./report.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const suite = argValue("--suite") ?? "exec";
if (suite !== "exec" && suite !== "structural") {
  console.error(`Unknown suite '${suite}'. Expected exec | structural.`);
  process.exit(2);
}

const resolved = resolveEvalProvider();
console.log(`Provider: ${resolved.label}  suite: ${suite}`);

const flushFixtures = () => resolved.finalize?.();
process.on("SIGINT", () => {
  flushFixtures();
  process.exit(130);
});
process.on("exit", flushFixtures);

if (suite === "exec") {
  const { runExecEval, formatExecReport } = await import("./execution/runner.js");
  const { defaultExecConfigs } = await import("./execution/seed-dialects.js");
  const { EXEC_CASES } = await import("./execution/exec-cases.js");

  const dialectFilter = process.env.EVAL_DIALECTS?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const caseFilter = process.env.EVAL_CASES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let dialectConfigs: ExecDialectConfig[] | undefined;
  if (dialectFilter?.length) {
    const all = defaultExecConfigs();
    dialectConfigs = all.filter((c) => dialectFilter.includes(c.dialect));
    const missing = dialectFilter.filter((d) => !dialectConfigs!.some((c) => c.dialect === d));
    if (missing.length) {
      console.error(`Unknown dialect(s): ${missing.join(", ")}`);
      process.exit(2);
    }
  }

  const caseMatches = (id: string) =>
    caseFilter?.some((f) => (f.endsWith("*") ? id.startsWith(f.slice(0, -1)) : id === f)) ?? false;
  const cases = caseFilter?.length ? EXEC_CASES.filter((c) => caseMatches(c.id)) : undefined;
  if (caseFilter?.length && cases?.length === 0) {
    console.error(`No exec cases matched: ${caseFilter.join(", ")}`);
    process.exit(2);
  }

  const schemaModeArg = argValue("--schema-mode") ?? process.env.EVAL_SCHEMA_MODE ?? "provided";
  const schemaModes =
    schemaModeArg === "both"
      ? (["provided", "free"] as const)
      : schemaModeArg === "free"
        ? (["free"] as const)
        : (["provided"] as const);

  const report = await runExecEval({
    provider: resolved.provider,
    providerLabel: resolved.label,
    callStats: resolved.callStats,
    cases,
    dialectConfigs,
    seed: process.env.EVAL_NO_SEED !== "1",
    schemaModes: [...schemaModes]
  });

  resolved.finalize?.();
  console.log(formatExecReport(report));

  const { jsonPath, mdPath } = writeReportArtifacts(report, {
    kind: "exec",
    outDir: process.env.EVAL_REPORTS
  });
  console.log(`\nReport: ${mdPath}`);
  console.log(`Data:   ${jsonPath}`);
} else {
  const { runEval, formatEvalReport } = await import("./runner.js");
  const { EVAL_DATASET } = await import("./dataset.js");
  const caseFilter = process.env.EVAL_CASES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const dataset = caseFilter?.length
    ? EVAL_DATASET.filter((c) => caseFilter.includes(c.id))
    : EVAL_DATASET;
  if (caseFilter?.length && dataset.length === 0) {
    console.error(`No dataset cases matched: ${caseFilter.join(", ")}`);
    process.exit(2);
  }

  const report = await runEval(dataset, resolved.provider);
  resolved.finalize?.();
  console.log(formatEvalReport(report));

  const { jsonPath, mdPath } = writeStructuralReportArtifacts(report, resolved.label, {
    outDir: process.env.EVAL_REPORTS
  });
  console.log(`\nReport: ${mdPath}`);
  console.log(`Data:   ${jsonPath}`);
}
