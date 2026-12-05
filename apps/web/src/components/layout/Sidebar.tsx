import clsx from "clsx";
import { Database, FileStack, Settings2, ShieldCheck, SlidersHorizontal } from "lucide-react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Seal } from "../seal/Seal.js";

export type SidebarSection = "mode" | "schema" | "privacy" | "settings";

interface SidebarProps {
  active: SidebarSection;
  onSelect: (section: SidebarSection) => void;
}

const MODE_LABEL_KEY = {
  query_generator: "generator",
  schema_only: "schemaOnly",
  private_execution: "privateExecution"
} as const;

export function Sidebar({ active, onSelect }: SidebarProps) {
  const { t } = useUiLanguage();
  const { session, schema } = useWorkspace();

  const items: Array<{ id: SidebarSection; label: string; icon: React.ReactNode }> = [
    { id: "mode", label: t.sidebar.mode, icon: <SlidersHorizontal size={16} /> },
    { id: "schema", label: t.sidebar.schema, icon: <FileStack size={16} /> },
    { id: "privacy", label: t.sidebar.privacy, icon: <ShieldCheck size={16} /> },
    { id: "settings", label: t.sidebar.settings, icon: <Settings2 size={16} /> }
  ];

  const modeLabel = session.data ? t.modes[MODE_LABEL_KEY[session.data.mode]] : "—";

  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 border-b border-ink-line/10 pb-4 dark:border-paper-line/10 lg:w-64 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-4">
      <div className="rounded-xl border border-ink-line/15 bg-paper-softer p-3 dark:border-paper-line/10 dark:bg-ink-softer">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-ink/50 dark:text-paper/50">
          <Database size={13} />
          {t.sidebar.database}
        </div>
        <p className="mt-1 truncate text-sm font-medium text-ink dark:text-paper">
          {schema.data?.displayName ??
            (schema.data ? schema.data.sourceType.replace("_", " ") : "—")}
        </p>
        <div className="mt-2">
          <Seal
            state={session.data?.executionAllowed ? "validated" : "pending"}
            size="sm"
            label={session.data?.executionAllowed ? "Live" : modeLabel}
          />
        </div>
      </div>

      <nav
        className="flex flex-row gap-1 overflow-x-auto lg:flex-col lg:overflow-visible"
        aria-label="Workspace sections"
      >
        {items.map((item) => (
          <button
            key={item.id}
            onClick={() => onSelect(item.id)}
            aria-current={active === item.id ? "page" : undefined}
            className={clsx(
              "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors lg:shrink",
              active === item.id
                ? "bg-ink text-paper dark:bg-paper dark:text-ink"
                : "text-ink/70 hover:bg-paper-soft dark:text-paper/70 dark:hover:bg-ink-softer"
            )}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>
    </aside>
  );
}
