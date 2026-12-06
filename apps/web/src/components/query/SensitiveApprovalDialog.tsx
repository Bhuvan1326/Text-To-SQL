import { ShieldAlert } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { Spinner } from "../common/States.js";

export function SensitiveApprovalDialog() {
  const { t } = useUiLanguage();
  const { pendingColumnApproval, generation, respondToColumnApproval, dismissColumnApproval } =
    useWorkspace();
  const [selected, setSelected] = useState<Set<string> | null>(null);

  if (!pendingColumnApproval) return null;

  const checked =
    selected ?? new Set(pendingColumnApproval.columns.map((c) => `${c.table}.${c.column}`));

  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const handleApprove = () => {
    void respondToColumnApproval([...checked]);
  };

  const sa = t.sensitiveApproval;

  return (
    <div
      role="dialog"
      aria-labelledby="sensitive-approval-title"
      className="rounded-xl border border-ochre/40 bg-ochre-soft p-4 dark:border-ochre/30 dark:bg-ochre-dark/15"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ochre text-white">
          <ShieldAlert size={16} />
        </span>
        <div className="flex-1">
          <h3
            id="sensitive-approval-title"
            className="font-display text-base font-medium text-ochre-dark dark:text-ochre"
          >
            {sa.title}
          </h3>
          <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
            {pendingColumnApproval.columns.length > 0 ? sa.intro : ""}
          </p>
          {pendingColumnApproval.columns.length > 0 && (
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="text-ink/50 dark:text-paper/50">
                  <th className="py-1 pr-2 font-medium">{sa.table}</th>
                  <th className="py-1 pr-2 font-medium">{sa.column}</th>
                  <th className="py-1 pr-2 font-medium">{sa.type}</th>
                  <th className="py-1 font-medium">{sa.reason}</th>
                </tr>
              </thead>
              <tbody>
                {pendingColumnApproval.columns.map((col) => {
                  const id = `${col.table}.${col.column}`;
                  return (
                    <tr key={id} className="border-t border-ochre/20">
                      <td className="py-1.5 pr-2 font-mono">{col.table}</td>
                      <td className="py-1.5 pr-2">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={checked.has(id)}
                            onChange={() => toggle(id)}
                            className="accent-ochre"
                          />
                          <span className="font-mono">{col.column}</span>
                        </label>
                      </td>
                      <td className="py-1.5 pr-2">{col.type.toLowerCase()}</td>
                      <td className="py-1.5">{col.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="mt-3 flex gap-2">
            <Button onClick={handleApprove} disabled={checked.size === 0 || generation.loading}>
              {generation.loading ? <Spinner /> : sa.approve}
            </Button>
            <Button variant="ghost" onClick={dismissColumnApproval} disabled={generation.loading}>
              {sa.cancel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
