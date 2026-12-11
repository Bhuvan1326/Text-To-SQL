import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ExecEvalReport } from "./execution/runner.js";
import type { EvalReport } from "./runner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPORTS_DIR = path.join(__dirname, "reports");

function pct(n: number, d: number): string {
  return d === 0 ? "-" : `${((n / d) * 100).toFixed(1)}%`;
}

export function reportToMarkdown(report: ExecEvalReport): string {
  const lines: string[] = [];
  lines.push(`# Execution Evaluation Report`);
  lines.push("");
  lines.push(`- Provider: \`${report.provider}\``);
  lines.push(`- Schema modes: ${report.schemaModes.join(", ")}`);
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(
    `- Accuracy: **${report.passedCases}/${report.totalCases} (${pct(report.passedCases, report.totalCases)})**`
  );
  lines.push(`- Provider calls: ${report.providerCalls} (retries: ${report.providerRetries})`);
  const m = report.metrics;
  const ratePct = (x: number) => `${(x * 100).toFixed(1)}%`;
  lines.push("");
  lines.push(`## Metrics`);
  lines.push("");
  lines.push(`| Metric | Rate |`);
  lines.push(`|---|---|`);
  lines.push(`| Generation success | ${ratePct(m.generationSuccessRate)} |`);
  lines.push(`| Semantic validation | ${ratePct(m.semanticValidationRate)} |`);
  lines.push(`| Execution eligible | ${ratePct(m.executionEligibleRate)} |`);
  lines.push(`| Execution success | ${ratePct(m.executionSuccessRate)} |`);
  lines.push(`| Execution accuracy | ${ratePct(m.executionAccuracy)} |`);
  lines.push(`| Result equivalence | ${ratePct(m.resultEquivalenceAccuracy)} |`);
  lines.push(`| Failure rate | ${ratePct(m.failureRate)} |`);
  lines.push(`| Timeout rate | ${ratePct(m.timeoutRate)} |`);
  lines.push("");
  lines.push(`## By dialect`);
  lines.push("");
  lines.push(`| Dialect | Passed | Total | Accuracy | Avg gen (ms) | Avg exec (ms) |`);
  lines.push(`|---|---|---|---|---|---|`);
  for (const d of report.dialects) {
    if (!d.available) {
      lines.push(`| ${d.dialect} | — | — | unavailable | — | — |`);
      continue;
    }
    lines.push(
      `| ${d.dialect} | ${d.passedCases} | ${d.totalCases} | ${pct(d.passedCases, d.totalCases)} | ${d.avgGenerationMs} | ${d.avgExecMs ?? "-"} |`
    );
  }
  lines.push("");
  lines.push(`## By difficulty`);
  lines.push("");
  const diffs = new Map<string, { passed: number; total: number }>();
  for (const d of report.dialects) {
    for (const [k, v] of Object.entries(d.byDifficulty)) {
      const cur = diffs.get(k) ?? { passed: 0, total: 0 };
      cur.passed += v.passed;
      cur.total += v.total;
      diffs.set(k, cur);
    }
  }
  lines.push(`| Difficulty | Passed | Total | Accuracy |`);
  lines.push(`|---|---|---|---|`);
  for (const [k, v] of [...diffs.entries()].sort()) {
    lines.push(`| ${k} | ${v.passed} | ${v.total} | ${pct(v.passed, v.total)} |`);
  }
  lines.push("");
  lines.push(`## By category`);
  lines.push("");
  const cats = new Map<string, { passed: number; total: number }>();
  for (const d of report.dialects) {
    for (const [k, v] of Object.entries(d.byCategory)) {
      const cur = cats.get(k) ?? { passed: 0, total: 0 };
      cur.passed += v.passed;
      cur.total += v.total;
      cats.set(k, cur);
    }
  }
  lines.push(`| Category | Passed | Total | Accuracy |`);
  lines.push(`|---|---|---|---|`);
  for (const [k, v] of [...cats.entries()].sort()) {
    lines.push(`| ${k} | ${v.passed} | ${v.total} | ${pct(v.passed, v.total)} |`);
  }
  lines.push("");
  if (report.schemaModes.length > 1) {
    lines.push(`## By schema mode`);
    lines.push("");
    lines.push(`| Mode | Passed | Total | Accuracy |`);
    lines.push(`|---|---|---|---|`);
    for (const mode of report.schemaModes) {
      let p = 0;
      let t = 0;
      for (const d of report.dialects) {
        p += d.byMode[mode]?.passed ?? 0;
        t += d.byMode[mode]?.total ?? 0;
      }
      lines.push(`| ${mode} | ${p} | ${t} | ${ratePct(t === 0 ? 0 : p / t)} |`);
    }
    lines.push("");
  }
  const failCats = new Map<string, number>();
  for (const f of report.caseResults) {
    if (f.failureCategory)
      failCats.set(f.failureCategory, (failCats.get(f.failureCategory) ?? 0) + 1);
  }
  if (failCats.size > 0) {
    lines.push(`## Failure categories`);
    lines.push("");
    for (const [k, v] of [...failCats.entries()].sort()) {
      lines.push(`- ${k}: ${v}`);
    }
    lines.push("");
  }
  const failures = report.caseResults.filter((r) => !r.passed);
  if (failures.length > 0) {
    lines.push(`## Failures (${failures.length})`);
    lines.push("");
    for (const f of failures) {
      const bad = f.checks
        .filter((c) => !c.passed)
        .map((c) => `${c.dimension}: ${c.detail}`)
        .join(" | ");
      lines.push(
        `- \`${f.caseId}\` [${f.dialect}/${f.schemaMode}] ${f.status}${f.failureCategory ? ` (${f.failureCategory})` : ""} — ${bad}`
      );
      if (f.query) lines.push(`  - query: \`${f.query.slice(0, 200)}\``);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function structuralReportToMarkdown(report: EvalReport, provider: string): string {
  const lines: string[] = [];
  lines.push(`# Structural Evaluation Report`);
  lines.push("");
  lines.push(`- Provider: \`${provider}\``);
  lines.push(
    `- Cases: **${report.passedCases}/${report.totalCases} (${pct(report.passedCases, report.totalCases)})**`
  );
  lines.push("");
  const table = (title: string, stats: Record<string, { passed: number; total: number }>) => {
    lines.push(`## ${title}`);
    lines.push("");
    lines.push(`| Key | Passed | Total | Accuracy |`);
    lines.push(`|---|---|---|---|`);
    for (const [k, v] of Object.entries(stats).sort()) {
      lines.push(`| ${k} | ${v.passed} | ${v.total} | ${pct(v.passed, v.total)} |`);
    }
    lines.push("");
  };
  table("By difficulty", report.byDifficulty);
  table("By mode", report.byMode);
  table("By dimension", report.byDimension);
  const failures = report.results.filter((r) => !r.passed);
  if (failures.length > 0) {
    lines.push(`## Failures (${failures.length})`);
    lines.push("");
    for (const f of failures.slice(0, 60)) {
      const bad = f.checks
        .filter((c) => !c.passed)
        .map((c) => c.dimension)
        .join(", ");
      lines.push(`- \`${f.caseId}\` [${f.difficulty}/${f.mode}] — failed: ${bad}`);
    }
    if (failures.length > 60) lines.push(`- … and ${failures.length - 60} more`);
    lines.push("");
  }
  return lines.join("\n");
}

export function writeStructuralReportArtifacts(
  report: EvalReport,
  provider: string,
  opts: { outDir?: string } = {}
): { jsonPath: string; mdPath: string } {
  const outDir = opts.outDir ?? REPORTS_DIR;
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeProvider = provider.replace(/[^a-z0-9._-]+/gi, "-").toLowerCase();
  const base = `${stamp}-structural-${safeProvider}`;
  const jsonPath = path.join(outDir, `${base}.json`);
  const mdPath = path.join(outDir, `${base}.md`);
  writeFileSync(
    jsonPath,
    JSON.stringify({ provider, suite: "structural", report }, null, 2) + "\n",
    "utf8"
  );
  writeFileSync(mdPath, structuralReportToMarkdown(report, provider) + "\n", "utf8");
  return { jsonPath, mdPath };
}

export interface WriteReportOptions {
  kind?: string;
  outDir?: string;
}

export function writeReportArtifacts(
  report: ExecEvalReport,
  opts: WriteReportOptions = {}
): { jsonPath: string; mdPath: string } {
  const kind = opts.kind ?? "exec";
  const outDir = opts.outDir ?? REPORTS_DIR;
  mkdirSync(outDir, { recursive: true });
  const stamp = report.generatedAt.replace(/[:.]/g, "-");
  const safeProvider = report.provider.replace(/[^a-z0-9._-]+/gi, "-").toLowerCase();
  const base = `${stamp}-${kind}-${safeProvider}`;
  const jsonPath = path.join(outDir, `${base}.json`);
  const mdPath = path.join(outDir, `${base}.md`);
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  writeFileSync(mdPath, reportToMarkdown(report) + "\n", "utf8");
  return { jsonPath, mdPath };
}
