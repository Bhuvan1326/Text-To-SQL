import type { ExecutionResult } from "@querypilot/shared";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";

import { useUiLanguage } from "../../context/UiLanguageContext.js";

import { ResultsTable } from "./ResultsTable.js";

/**
 * Only renders a chart when the backend's own chartSuggestion says one is
 * appropriate (suggestChart() in apps/api/src/routes/query.ts) — this
 * component never invents a chart type for data that doesn't suit one,
 * matching the product spec's "avoid misleading charts" requirement.
 */
export function ChartPanel({ result }: { result: ExecutionResult }) {
  const { t } = useUiLanguage();
  const [view, setView] = useState<"table" | "chart">(
    result.chartSuggestion?.type !== "none" ? "chart" : "table"
  );

  const suggestion = result.chartSuggestion;
  const canChart = suggestion && suggestion.type !== "none" && suggestion.x && suggestion.y;

  if (!canChart) {
    return <ResultsTable result={result} />;
  }

  const data = result.rows.map((row) => {
    const rec: Record<string, unknown> = {};
    result.columns.forEach((col, i) => {
      rec[col.name] = row[i];
    });
    return rec;
  });

  return (
    <div>
      <div className="mb-3 inline-flex overflow-hidden rounded-lg border border-ink-line/25 dark:border-paper-line/20">
        {(["chart", "table"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={`px-3 py-1 text-sm font-medium transition-colors ${
              view === v
                ? "bg-ink text-paper dark:bg-paper dark:text-ink"
                : "text-ink/60 hover:bg-paper-soft dark:text-paper/60 dark:hover:bg-ink-softer"
            }`}
          >
            {v === "chart" ? t.results.showChart : t.results.showTable}
          </button>
        ))}
      </div>

      {view === "table" ? (
        <ResultsTable result={result} />
      ) : (
        <div className="h-72 rounded-xl border border-ink-line/15 bg-paper-softer p-4 dark:border-paper-line/10 dark:bg-ink-softer">
          <ResponsiveContainer width="100%" height="100%">
            {suggestion.type === "line" ? (
              <LineChart data={data}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="text-ink-line/30 dark:text-paper-line/15"
                />
                <XAxis dataKey={suggestion.x!} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey={suggestion.y!}
                  stroke="#2f6f5e"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            ) : (
              <BarChart data={data}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="text-ink-line/30 dark:text-paper-line/15"
                />
                <XAxis dataKey={suggestion.x!} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey={suggestion.y!} fill="#2f6f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
