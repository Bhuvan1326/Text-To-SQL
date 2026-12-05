import { useEffect, useRef } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { Spinner } from "../common/States.js";

interface ExecutionConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirmed: () => void;
}

export function ExecutionConfirmDialog({
  open,
  onClose,
  onConfirmed
}: ExecutionConfirmDialogProps) {
  const { t } = useUiLanguage();
  const { schema, generation, execution, executeCurrent } = useWorkspace();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) dialogRef.current?.focus();
  }, [open]);

  if (!open || !generation.data) return null;

  const handleExecute = async () => {
    await executeCurrent();
    onConfirmed();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-ink-line/20 bg-paper-softer p-5 shadow-panel dark:border-paper-line/15 dark:bg-ink-softer"
      >
        <h2
          id="confirm-title"
          className="font-display text-lg font-medium text-ink dark:text-paper"
        >
          {t.confirm.title}
        </h2>

        <dl className="mt-4 space-y-2 text-sm">
          <Row
            label={t.confirm.database}
            value={schema.data?.displayName ?? schema.data?.sourceType ?? "—"}
          />
          <Row label={t.confirm.operation} value={generation.data.queryType ?? "SELECT"} />
          <Row label={t.confirm.tables} value={generation.data.tablesUsed.join(", ") || "—"} />
          <Row label={t.confirm.maxRows} value="1000" />
        </dl>

        <p className="mt-4 rounded-lg bg-seal-soft px-3 py-2 text-xs text-seal-dark dark:bg-seal-dark/20 dark:text-seal">
          {t.confirm.readOnlyNote}
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.confirm.cancel}
          </Button>
          <Button onClick={handleExecute} disabled={execution.loading}>
            {execution.loading ? <Spinner /> : t.confirm.execute}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink/50 dark:text-paper/50">{label}</dt>
      <dd className="text-right font-mono text-ink dark:text-paper">{value}</dd>
    </div>
  );
}
