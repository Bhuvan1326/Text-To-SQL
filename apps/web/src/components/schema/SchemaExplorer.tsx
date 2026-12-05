import type { SchemaTable } from "@querypilot/shared";
import clsx from "clsx";
import { Key, Link2, Table2 } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { EmptyState } from "../common/States.js";

export function SchemaExplorer() {
  const { t } = useUiLanguage();
  const { schema, approvedSensitiveColumns, approveSensitiveColumn } = useWorkspace();

  if (!schema.data) {
    return (
      <EmptyState
        icon={<Table2 className="text-ink/30 dark:text-paper/30" />}
        title={t.schema.explorerEmpty}
      />
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-display text-sm font-medium text-ink dark:text-paper">
          {t.schema.explorerTitle}
        </h3>
        <span className="text-xs text-ink/50 dark:text-paper/50">
          {schema.data.tables.length} {t.schema.tablesFound}
        </span>
      </div>
      <ul className="space-y-2">
        {schema.data.tables.map((table) => (
          <TableNode
            key={table.name}
            table={table}
            approvedSensitiveColumns={approvedSensitiveColumns}
            onApprove={approveSensitiveColumn}
            sensitiveLabel={t.schema.sensitiveColumn}
          />
        ))}
      </ul>
    </div>
  );
}

function TableNode({
  table,
  approvedSensitiveColumns,
  onApprove,
  sensitiveLabel
}: {
  table: SchemaTable;
  approvedSensitiveColumns: string[];
  onApprove: (id: string) => void;
  sensitiveLabel: string;
}) {
  const [open, setOpen] = useState(true);

  return (
    <li className="rounded-lg border border-ink-line/15 bg-paper-softer dark:border-paper-line/10 dark:bg-ink-softer">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 font-mono text-sm font-medium text-ink dark:text-paper">
          <Table2 size={14} className="text-ink/40 dark:text-paper/40" />
          {table.name}
          {table.approxRowCount !== null && (
            <span className="text-xs font-normal text-ink/40 dark:text-paper/40">
              ~{table.approxRowCount} rows
            </span>
          )}
        </span>
      </button>
      {open && (
        <ul className="space-y-0.5 px-3 pb-2 font-mono text-xs">
          {table.columns.map((col) => {
            const id = `${table.name}.${col.name}`;
            const approved = approvedSensitiveColumns.includes(id);
            return (
              <li key={col.name} className="flex items-center justify-between gap-2 py-0.5">
                <span className="flex items-center gap-1.5 text-ink/80 dark:text-paper/80">
                  {col.primaryKey && (
                    <Key size={11} className="text-ochre" aria-label="Primary key" />
                  )}
                  {table.foreignKeys.some((fk) => fk.column === col.name) && (
                    <Link2 size={11} className="text-slate" aria-label="Foreign key" />
                  )}
                  {col.name}
                  <span className="text-ink/40 dark:text-paper/40">{col.type.toLowerCase()}</span>
                </span>
                {col.sensitive && (
                  <button
                    onClick={() => onApprove(id)}
                    className={clsx(
                      "rounded px-1.5 py-0.5 text-[10px] font-sans font-medium",
                      approved
                        ? "bg-seal-soft text-seal-dark dark:bg-seal-dark/30 dark:text-seal"
                        : "bg-ochre-soft text-ochre-dark hover:bg-ochre/30 dark:bg-ochre-dark/20 dark:text-ochre"
                    )}
                  >
                    {approved ? "approved" : sensitiveLabel}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
