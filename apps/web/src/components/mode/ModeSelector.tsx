import clsx from "clsx";
import { Database, FileText, ShieldCheck } from "lucide-react";

import type { AppMode } from "../../api-client/index.js";
import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";

const MODES: Array<{
  id: AppMode;
  icon: React.ReactNode;
  labelKey: "generator" | "schemaOnly" | "privateExecution";
  descKey: "generatorDesc" | "schemaOnlyDesc" | "privateExecutionDesc";
}> = [
  {
    id: "query_generator",
    icon: <FileText size={18} />,
    labelKey: "generator",
    descKey: "generatorDesc"
  },
  {
    id: "schema_only",
    icon: <ShieldCheck size={18} />,
    labelKey: "schemaOnly",
    descKey: "schemaOnlyDesc"
  },
  {
    id: "private_execution",
    icon: <Database size={18} />,
    labelKey: "privateExecution",
    descKey: "privateExecutionDesc"
  }
];

/**
 * Mode here is a *display* concept: the backend derives the effective
 * mode automatically (computeMode in metadata-store.ts) from whether a
 * database has been uploaded. This selector explains the three modes and
 * reflects the current one — it does not send a "set mode" API call
 * because there isn't one; uploading a database is what moves a session
 * from query_generator/schema_only into private_execution.
 */
export function ModeSelector() {
  const { t } = useUiLanguage();
  const { session } = useWorkspace();
  const currentMode = session.data?.mode ?? "query_generator";

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {MODES.map((mode) => {
        const isActive = mode.id === currentMode;
        return (
          <div
            key={mode.id}
            aria-current={isActive ? "true" : undefined}
            className={clsx(
              "rounded-xl border p-4 transition-colors",
              isActive
                ? "border-seal bg-seal-soft dark:border-seal dark:bg-seal-dark/20"
                : "border-ink-line/20 bg-paper-softer dark:border-paper-line/15 dark:bg-ink-softer"
            )}
          >
            <div
              className={clsx(
                "mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg",
                isActive
                  ? "bg-seal text-white"
                  : "bg-paper text-ink/60 dark:bg-ink dark:text-paper/60"
              )}
            >
              {mode.icon}
            </div>
            <p className="font-display text-base font-medium text-ink dark:text-paper">
              {t.modes[mode.labelKey]}
            </p>
            <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">{t.modes[mode.descKey]}</p>
            {isActive && (
              <p className="mt-2 font-mono text-[11px] uppercase tracking-wide text-seal-dark dark:text-seal">
                Active
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
