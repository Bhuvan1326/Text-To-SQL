import { AlertTriangle, ArrowRight } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { CodeDisplay } from "../common/CodeDisplay.js";
import { Spinner } from "../common/States.js";
import { Seal } from "../seal/Seal.js";

import { ClarificationDialog } from "./ClarificationDialog.js";
import { ExecutionConfirmDialog } from "./ExecutionConfirmDialog.js";
import { SensitiveApprovalDialog } from "./SensitiveApprovalDialog.js";

export function GenerationResult({ onExecuted }: { onExecuted: () => void }) {
  const { t } = useUiLanguage();
  const { session, generation, followUp, sensitiveApprovalsGranted } = useWorkspace();
  const [followUpText, setFollowUpText] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!generation.data) return null;
  const result = generation.data;

  if (result.needsClarification) {
    if (result.approvalRequest) {
      return <SensitiveApprovalDialog />;
    }
    return <ClarificationDialog question={result.clarificationQuestion ?? ""} />;
  }

  if (result.status === "error" || !result.query) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-brick/30 bg-brick-soft p-4 dark:border-brick/30 dark:bg-brick-dark/15">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-brick" />
        <div>
          <p className="font-medium text-brick-dark dark:text-brick">{t.result.safetyFailed}</p>
          {result.warnings.map((w, i) => (
            <p key={i} className="mt-1 text-sm text-brick-dark/80 dark:text-brick/80">
              {w}
            </p>
          ))}
        </div>
      </div>
    );
  }

  const canExecute =
    Boolean(session.data?.executionAllowed) &&
    result.safety?.validated &&
    result.schemaContext !== "none" &&
    result.executionEligible !== false;
  const syntaxOnly = result.safety?.identifierScope === "syntax_only";
  const complexityLabel = result.complexity
    ? {
        easy: t.result.complexityEasy,
        medium: t.result.complexityMedium,
        hard: t.result.complexityHard,
        expert: t.result.complexityExpert
      }[result.complexity]
    : null;
  const complexityClass = {
    easy: "bg-seal-soft text-seal-dark dark:bg-seal-dark/20 dark:text-seal",
    medium: "bg-slate-soft text-slate-dark dark:bg-slate-dark/30 dark:text-slate",
    hard: "bg-ochre-soft text-ochre-dark dark:bg-ochre-dark/20 dark:text-ochre",
    expert: "bg-brick-soft text-brick-dark dark:bg-brick-dark/20 dark:text-brick"
  }[result.complexity ?? "easy"];

  const handleFollowUp = () => {
    if (!followUpText.trim()) return;
    void followUp(followUpText);
    setFollowUpText("");
  };

  return (
    <div className="animate-fade-up space-y-4">
      {sensitiveApprovalsGranted.length > 0 && (
        <p className="rounded-lg border border-seal/30 bg-seal-soft px-3 py-2 text-xs text-seal-dark dark:border-seal/30 dark:bg-seal-dark/20 dark:text-seal">
          {t.sensitiveApproval.grantedNote}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-base font-medium text-ink dark:text-paper">
            {t.result.generatedQuery}
          </h3>
          <span className="rounded-md bg-slate-soft px-2 py-0.5 font-mono text-xs text-slate-dark dark:bg-slate-dark/30 dark:text-slate">
            {t.result.targetDialect}: {result.dialect}
          </span>
          {result.schemaContext === "none" && (
            <span className="rounded-md bg-ochre-soft px-2 py-0.5 text-xs font-medium text-ochre-dark dark:bg-ochre-dark/20 dark:text-ochre">
              {t.result.noSchemaBadge}
            </span>
          )}
          {complexityLabel && (
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-medium ${complexityClass}`}
              title={`${t.result.complexity}: ${complexityLabel}`}
            >
              {complexityLabel}
            </span>
          )}
        </div>
        <Seal
          state={result.safety?.validated ? "validated" : "rejected"}
          label={
            result.safety?.validated
              ? syntaxOnly
                ? t.result.syntaxOnlyValidated
                : t.result.safetyValidated
              : t.result.safetyFailed
          }
          animate
        />
      </div>

      {result.schemaContext === "none" && (
        <div className="rounded-lg border border-ochre/40 bg-ochre-soft p-3 dark:border-ochre/30 dark:bg-ochre-dark/15">
          <p className="text-sm text-ochre-dark dark:text-ochre">{t.result.noSchemaInfo}</p>
          {(result.inferredIdentifiers?.length ?? 0) > 0 && (
            <div className="mt-2">
              <SectionLabel className="text-ochre-dark dark:text-ochre">
                {t.result.inferredIdentifiers}
              </SectionLabel>
              <div className="flex flex-wrap gap-1">
                {result.inferredIdentifiers!.map((id) => (
                  <Chip key={id}>{id}</Chip>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <CodeDisplay
        code={result.formattedQuery ?? result.query}
        language={result.queryLanguage === "mongodb_pipeline" ? "json" : "sql"}
        ariaLabel={t.result.generatedQuery}
      />

      {result.semanticValidation && (
        <div
          className={`rounded-lg border p-3 ${
            result.semanticValidation.passed
              ? "border-seal/30 bg-seal-soft dark:border-seal/30 dark:bg-seal-dark/15"
              : "border-ochre/40 bg-ochre-soft dark:border-ochre/30 dark:bg-ochre-dark/15"
          }`}
        >
          <SectionLabel
            className={
              result.semanticValidation.passed
                ? "text-seal-dark dark:text-seal"
                : "text-ochre-dark dark:text-ochre"
            }
          >
            {t.result.semanticValidation}
          </SectionLabel>
          {result.semanticValidation.passed ? (
            <p className="text-sm text-seal-dark dark:text-seal">{t.result.semanticVerified}</p>
          ) : (
            <ul className="list-inside list-disc space-y-0.5 text-sm text-ochre-dark dark:text-ochre">
              {result.semanticValidation.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {result.executionEligible === false && (
        <p className="rounded-lg border border-ochre/40 bg-ochre-soft px-3 py-2 text-xs text-ochre-dark dark:border-ochre/30 dark:bg-ochre-dark/15 dark:text-ochre">
          {t.result.executionNotEligible}
        </p>
      )}

      {result.explanation && (
        <div>
          <SectionLabel>{t.result.explanation}</SectionLabel>
          <p className="text-sm leading-relaxed text-ink/80 dark:text-paper/80">
            {result.explanation}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {result.tablesUsed.length > 0 && (
          <div>
            <SectionLabel>{t.result.tablesUsed}</SectionLabel>
            <div className="flex flex-wrap gap-1">
              {result.tablesUsed.map((tName) => (
                <Chip key={tName}>{tName}</Chip>
              ))}
            </div>
          </div>
        )}
        {result.columnsUsed.length > 0 && (
          <div>
            <SectionLabel>{t.result.columnsUsed}</SectionLabel>
            <div className="flex flex-wrap gap-1">
              {result.columnsUsed.map((c) => (
                <Chip key={c}>{c}</Chip>
              ))}
            </div>
          </div>
        )}
      </div>

      {result.assumptions.length > 0 && (
        <div>
          <SectionLabel>{t.result.assumptions}</SectionLabel>
          <ul className="list-inside list-disc space-y-0.5 text-sm text-ink/70 dark:text-paper/70">
            {result.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      )}

      {result.warnings.length > 0 && (
        <div className="rounded-lg bg-ochre-soft p-3 dark:bg-ochre-dark/15">
          <SectionLabel className="text-ochre-dark dark:text-ochre">
            {t.result.warnings}
          </SectionLabel>
          <ul className="list-inside list-disc space-y-0.5 text-sm text-ochre-dark dark:text-ochre">
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {result.confidence !== null && (
        <p className="text-xs text-ink/40 dark:text-paper/40">
          {t.result.confidence}: {Math.round(result.confidence * 100)}%
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-ink-line/10 pt-3 dark:border-paper-line/10">
        {canExecute && <Button onClick={() => setConfirmOpen(true)}>{t.result.execute}</Button>}
        <div className="flex flex-1 items-center gap-2">
          <input
            type="text"
            value={followUpText}
            onChange={(e) => setFollowUpText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleFollowUp()}
            placeholder={t.result.followUpPlaceholder}
            className="min-w-[10rem] flex-1 rounded-lg border border-ink-line/25 bg-paper-softer px-3 py-1.5 text-sm text-ink outline-none focus:border-seal dark:border-paper-line/20 dark:bg-ink dark:text-paper"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={handleFollowUp}
            disabled={!followUpText.trim() || generation.loading}
          >
            {generation.loading ? (
              <Spinner />
            ) : (
              <>
                {t.result.followUp}
                <ArrowRight size={14} />
              </>
            )}
          </Button>
        </div>
      </div>

      <ExecutionConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirmed={() => {
          setConfirmOpen(false);
          onExecuted();
        }}
      />
    </div>
  );
}

function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={`mb-1 text-xs font-medium uppercase tracking-wide text-ink/50 dark:text-paper/50 ${className ?? ""}`}
    >
      {children}
    </p>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-md bg-slate-soft px-2 py-0.5 font-mono text-xs text-slate-dark dark:bg-slate-dark/30 dark:text-slate">
      {children}
    </span>
  );
}
