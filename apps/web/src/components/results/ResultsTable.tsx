import type { ExecutionResult } from "@text-to-sql/shared";
import { Download } from "lucide-react";
import { useMemo, useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { Button } from "../common/Button.js";
import { EmptyState } from "../common/States.js";

const PAGE_SIZE = 25;

export function ResultsTable({ result }: { result: ExecutionResult }) {
  const { t } = useUiLanguage();
  const [page, setPage] = useState(0);

  const totalPages = Math.max(1, Math.ceil(result.rows.length / PAGE_SIZE));
  const pageRows = useMemo(
    () => result.rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [result.rows, page]
  );

  const handleExportCsv = () => {
    const header = result.columns.map((c) => c.name).join(",");
    const body = result.rows.map((row) => row.map((v) => csvEscape(v)).join(",")).join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "query-results.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (result.rows.length === 0) {
    return <EmptyState title={t.results.empty} />;
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink/50 dark:text-paper/50">
        <span>
          {result.rowCount} {t.results.rows} · {result.executionTimeMs}ms {t.results.executionTime}
          {result.truncated && (
            <span className="ml-1 text-ochre-dark dark:text-ochre">
              · {t.results.truncatedNote}
            </span>
          )}
        </span>
        <Button variant="secondary" size="sm" onClick={handleExportCsv}>
          <Download size={13} />
          {t.results.exportCsv}
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink-line/15 dark:border-paper-line/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-paper-soft dark:bg-ink-softer">
            <tr>
              {result.columns.map((col) => (
                <th
                  key={col.name}
                  className="whitespace-nowrap px-3 py-2 font-mono text-xs font-medium text-ink/60 dark:text-paper/60"
                >
                  {col.name}
                  <span className="ml-1 font-normal text-ink/30 dark:text-paper/30">
                    {col.type}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, ri) => (
              <tr
                key={ri}
                className="border-t border-ink-line/10 odd:bg-transparent even:bg-paper-soft/50 dark:border-paper-line/10 dark:even:bg-ink-softer/40"
              >
                {row.map((value, ci) => (
                  <td
                    key={ci}
                    className="whitespace-nowrap px-3 py-1.5 font-mono text-ink/80 dark:text-paper/80"
                  >
                    {formatCell(value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-2 flex items-center justify-center gap-2 text-sm">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            ‹
          </Button>
          <span className="text-ink/50 dark:text-paper/50">
            {page + 1} / {totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page === totalPages - 1}
          >
            ›
          </Button>
        </div>
      )}
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return String(value);
}

function csvEscape(value: unknown): string {
  const str = formatCell(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
