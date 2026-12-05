import { Cloud, Database, FileClock, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { useToast } from "../common/Toast.js";

export function PrivacyPanel() {
  const { t } = useUiLanguage();
  const { session, schema, deleteSessionData } = useWorkspace();
  const { notify } = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!session.data) return null;

  const s = session.data;
  const rowsSentToCloud = false; // Architecturally impossible — see docs/THREAT_MODEL.md T7; the LLM adapter never receives row data.

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteSessionData();
      notify("success", "Session data deleted.");
      setConfirmDelete(false);
    } catch {
      notify("error", "Could not delete session data.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="font-display text-lg font-medium text-ink dark:text-paper">
        {t.privacy.title}
      </h2>

      <dl className="divide-y divide-ink-line/10 rounded-xl border border-ink-line/15 dark:divide-paper-line/10 dark:border-paper-line/10">
        <PrivacyRow
          icon={<Database size={15} />}
          label={t.privacy.databaseUploaded}
          value={s.databaseConnected}
        />
        <PrivacyRow
          icon={<Cloud size={15} />}
          label={t.privacy.schemaSentToCloud}
          value={s.cloudAiEnabled && Boolean(schema.data)}
        />
        <PrivacyRow
          icon={<ShieldCheck size={15} />}
          label={t.privacy.rowsSentToCloud}
          value={rowsSentToCloud}
          forceNo
        />
        <PrivacyRow
          icon={<FileClock size={15} />}
          label={t.privacy.historyEnabled}
          value={s.privacy.saveQueryHistory}
        />
        <PrivacyRow
          icon={<Cloud size={15} />}
          label={t.privacy.telemetryEnabled}
          value={s.privacy.allowTelemetry}
        />
      </dl>

      <div className="rounded-xl border border-ink-line/15 bg-paper-softer p-3 text-sm dark:border-paper-line/10 dark:bg-ink-softer">
        <p className="text-ink/70 dark:text-paper/70">
          {t.privacy.sessionExpiry}:{" "}
          <span className="font-mono">{new Date(s.retentionDeadline).toLocaleString()}</span>
        </p>
        <p className="mt-1 text-ink/50 dark:text-paper/50">{t.privacy.fileRetention}</p>
      </div>

      {!confirmDelete ? (
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={15} />
          {t.privacy.deleteSession}
        </Button>
      ) : (
        <div className="rounded-xl border border-brick/30 bg-brick-soft p-3 dark:border-brick/30 dark:bg-brick-dark/15">
          <p className="text-sm text-brick-dark dark:text-brick">{t.privacy.deleteConfirm}</p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" size="sm" onClick={handleDelete} disabled={deleting}>
              {t.privacy.yes}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)}>
              {t.privacy.no}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function PrivacyRow({
  icon,
  label,
  value,
  forceNo
}: {
  icon: React.ReactNode;
  label: string;
  value: boolean;
  forceNo?: boolean;
}) {
  const shown = forceNo ? false : value;
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <span className="flex items-center gap-2 text-sm text-ink/70 dark:text-paper/70">
        {icon}
        {label}
      </span>
      <span
        className={`rounded px-2 py-0.5 text-xs font-medium ${
          shown
            ? "bg-ochre-soft text-ochre-dark dark:bg-ochre-dark/20 dark:text-ochre"
            : "bg-seal-soft text-seal-dark dark:bg-seal-dark/20 dark:text-seal"
        }`}
      >
        {shown ? "Yes" : "No"}
      </span>
    </div>
  );
}
