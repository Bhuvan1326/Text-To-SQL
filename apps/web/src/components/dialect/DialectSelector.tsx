import { SUPPORTED_DIALECTS, type DialectId } from "@text-to-sql/shared";
import clsx from "clsx";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";

const DIALECT_LABELS: Record<DialectId, string> = {
  sqlite: "SQLite",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  oracle: "Oracle",
  mssql: "SQL Server",
  mongodb: "MongoDB"
};

export function DialectSelector() {
  const { t } = useUiLanguage();
  const { dialect, setDialect } = useWorkspace();

  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-ink/50 dark:text-paper/50">
        {t.query.dialect}
      </label>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.query.dialect}>
        {SUPPORTED_DIALECTS.map((d) => {
          const isActive = dialect === d;
          return (
            <button
              key={d}
              role="radio"
              aria-checked={isActive}
              onClick={() => setDialect(d)}
              className={clsx(
                "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-ink bg-ink text-paper dark:border-paper dark:bg-paper dark:text-ink"
                  : "border-ink-line/30 text-ink/70 hover:border-ink/50 dark:border-paper-line/20 dark:text-paper/70"
              )}
            >
              {DIALECT_LABELS[d]}
              {d === "mongodb" && (
                <span className="rounded bg-ochre-soft px-1 text-[10px] font-normal text-ochre-dark dark:bg-ochre-dark/30 dark:text-ochre">
                  Pipeline
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
