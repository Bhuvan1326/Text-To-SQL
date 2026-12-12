import clsx from "clsx";
import { CheckCircle2, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { ErrorState, Spinner } from "../common/States.js";
import { useToast } from "../common/Toast.js";

type Tab = "ddl" | "upload";

export function SchemaInput() {
  const { t } = useUiLanguage();
  const {
    schema,
    submitDdl,
    uploadDatabase,
    pendingImportApproval,
    approvePendingImport,
    useSchemaForGeneration,
    setUseSchemaForGeneration
  } = useWorkspace();
  const { notify } = useToast();

  const [tab, setTab] = useState<Tab>("ddl");
  const [ddl, setDdl] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleParse = async () => {
    if (!ddl.trim()) return;
    await submitDdl(ddl);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const validExt = /\.(db|sqlite|sqlite3|csv|json)$/i.test(file.name);
    if (!validExt) {
      notify("error", "Please choose a .db, .sqlite, .sqlite3, .csv, or .json file.");
      return;
    }
    await uploadDatabase(file);
  };

  const handleApprove = async () => {
    await approvePendingImport();
    notify("success", "Import approved — you can now generate queries against it.");
  };

  return (
    <div className="rounded-xl border border-ink-line/20 bg-paper-softer p-4 dark:border-paper-line/15 dark:bg-ink-softer">
      <div
        className="mb-3 flex gap-1 border-b border-ink-line/15 dark:border-paper-line/15"
        role="tablist"
      >
        {(["ddl", "upload"] as Tab[]).map((t2) => (
          <button
            key={t2}
            role="tab"
            aria-selected={tab === t2}
            onClick={() => setTab(t2)}
            className={clsx(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              tab === t2
                ? "border-seal text-seal-dark dark:text-seal"
                : "border-transparent text-ink/50 hover:text-ink dark:text-paper/50 dark:hover:text-paper"
            )}
          >
            {t2 === "ddl" ? t.schema.pasteDDL : t.schema.uploadDatabase}
          </button>
        ))}
      </div>

      {tab === "ddl" && (
        <div role="tabpanel" className="space-y-3">
          <textarea
            value={ddl}
            onChange={(e) => setDdl(e.target.value)}
            placeholder={t.schema.ddlPlaceholder}
            rows={8}
            spellCheck={false}
            aria-label={t.schema.pasteDDL}
            className="w-full rounded-lg border border-ink-line/25 bg-paper-softer px-3 py-2 font-mono text-sm text-ink outline-none focus:border-seal dark:border-paper-line/20 dark:bg-ink dark:text-paper"
          />
          <div className="flex items-center gap-3">
            <Button onClick={handleParse} disabled={!ddl.trim() || schema.loading}>
              {schema.loading ? <Spinner label={t.schema.parsing} /> : t.schema.parseButton}
            </Button>
          </div>
        </div>
      )}

      {tab === "upload" && (
        <div role="tabpanel">
          <div
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-ink-line/30 px-6 py-8 text-center hover:border-seal dark:border-paper-line/25"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFile(e.dataTransfer.files[0]);
            }}
          >
            <UploadCloud size={28} className="text-ink/40 dark:text-paper/40" />
            <p className="text-sm text-ink/70 dark:text-paper/70">
              {schema.loading ? (
                <Spinner label={t.schema.uploading} />
              ) : (
                ".db · .sqlite · .sqlite3 · .csv · .json"
              )}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".db,.sqlite,.sqlite3,.csv,.json"
              className="sr-only"
              aria-label={t.schema.uploadDatabase}
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
          </div>

          {pendingImportApproval && schema.data && (
            <div className="mt-3 rounded-lg border border-ochre/40 bg-ochre-soft p-3 dark:border-ochre/30 dark:bg-ochre-dark/15">
              <p className="text-sm text-ochre-dark dark:text-ochre">
                Text-To-SQL inferred a schema from your file — review it in the explorer below, then
                approve it to start generating queries against it.
              </p>
              <Button size="sm" onClick={handleApprove} disabled={schema.loading} className="mt-2">
                {schema.loading ? (
                  <Spinner />
                ) : (
                  <>
                    <CheckCircle2 size={14} />
                    Approve inferred schema
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      )}

      {schema.data && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-ink/80 dark:text-paper/80">
          <input
            type="checkbox"
            checked={useSchemaForGeneration}
            onChange={(e) => setUseSchemaForGeneration(e.target.checked)}
            className="h-4 w-4 accent-seal"
          />
          {t.schema.useForGeneration}
        </label>
      )}

      {schema.error && (
        <div className="mt-3">
          <ErrorState message={schema.error} />
        </div>
      )}
      {schema.data?.warnings && schema.data.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-ochre-soft p-3 text-xs text-ochre-dark dark:bg-ochre-dark/20 dark:text-ochre">
          {schema.data.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
