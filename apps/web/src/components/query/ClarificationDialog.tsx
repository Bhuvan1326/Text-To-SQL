import { HelpCircle } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { Spinner } from "../common/States.js";

/**
 * Rendered instead of GenerationResult whenever needsClarification is
 * true. Never shows a fake/guessed query — the product spec is explicit
 * that this must not happen (§17: "do NOT display a fake query").
 */
export function ClarificationDialog({ question }: { question: string }) {
  const { t } = useUiLanguage();
  const { generation, generate } = useWorkspace();
  const [answer, setAnswer] = useState("");

  const handleRespond = () => {
    if (!answer.trim()) return;
    void generate(answer, { priorQueryId: generation.data?.queryId ?? null });
  };

  return (
    <div
      role="dialog"
      aria-labelledby="clarification-title"
      className="rounded-xl border border-ochre/40 bg-ochre-soft p-4 dark:border-ochre/30 dark:bg-ochre-dark/15"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ochre text-white">
          <HelpCircle size={16} />
        </span>
        <div className="flex-1">
          <h3
            id="clarification-title"
            className="font-display text-base font-medium text-ochre-dark dark:text-ochre"
          >
            {t.clarification.title}
          </h3>
          <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
            {question || t.clarification.body}
          </p>

          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRespond()}
              placeholder={t.result.followUpPlaceholder}
              className="flex-1 rounded-lg border border-ochre/40 bg-paper-softer px-3 py-2 text-sm text-ink outline-none focus:border-ochre dark:bg-ink dark:text-paper"
            />
            <Button onClick={handleRespond} disabled={!answer.trim() || generation.loading}>
              {generation.loading ? <Spinner /> : t.clarification.respond}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
