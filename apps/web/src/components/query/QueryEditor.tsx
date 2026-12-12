import { SUPPORTED_LANGUAGES, type LanguageCode } from "@text-to-sql/shared";
import clsx from "clsx";
import { Sparkles } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { Spinner } from "../common/States.js";

const LANG_LABEL: Record<LanguageCode, string> = { en: "English", hi: "हिन्दी", mr: "मराठी" };

export function QueryEditor() {
  const { t } = useUiLanguage();
  const {
    session,
    schema,
    generation,
    inputLanguage,
    setInputLanguage,
    outputLanguage,
    setOutputLanguage,
    generate
  } = useWorkspace();
  const [question, setQuestion] = useState("");

  const canGenerate = Boolean(session.data) && question.trim().length > 0 && !generation.loading;

  const handleGenerate = () => {
    if (!canGenerate) return;
    void generate(question);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleGenerate();
    }
  };

  return (
    <div className="rounded-xl border border-ink-line/20 bg-paper-softer p-4 dark:border-paper-line/15 dark:bg-ink-softer">
      <div className="mb-3 flex flex-wrap items-center gap-4">
        <LanguagePicker
          label={t.query.inputLanguage}
          value={inputLanguage}
          onChange={setInputLanguage}
        />
        <LanguagePicker
          label={t.query.outputLanguage}
          value={outputLanguage}
          onChange={setOutputLanguage}
        />
      </div>

      <label htmlFor="qp-question" className="sr-only">
        {t.query.title}
      </label>
      <textarea
        id="qp-question"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t.query.placeholder}
        disabled={!session.data}
        rows={3}
        lang={inputLanguage}
        className="w-full resize-none rounded-lg border border-ink-line/25 bg-paper-softer px-3 py-2.5 text-base text-ink outline-none focus:border-seal disabled:opacity-50 dark:border-paper-line/20 dark:bg-ink dark:text-paper"
      />

      {!schema.data && (
        <p className="mt-2 text-xs text-ink/50 dark:text-paper/50">{t.query.noSchemaHint}</p>
      )}

      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs text-ink/40 dark:text-paper/40">{t.query.shortcutHint}</span>
        <div className="flex gap-2">
          {question && (
            <Button variant="ghost" size="sm" onClick={() => setQuestion("")}>
              {t.query.resetLabel}
            </Button>
          )}
          <Button onClick={handleGenerate} disabled={!canGenerate}>
            {generation.loading ? (
              <Spinner label={t.query.generating} />
            ) : (
              <>
                <Sparkles size={15} />
                {t.query.generate}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LanguagePicker({
  label,
  value,
  onChange
}: {
  label: string;
  value: LanguageCode;
  onChange: (l: LanguageCode) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-ink/50 dark:text-paper/50">
        {label}
      </span>
      <div
        className="flex overflow-hidden rounded-md border border-ink-line/25 dark:border-paper-line/20"
        role="radiogroup"
        aria-label={label}
      >
        {SUPPORTED_LANGUAGES.map((code) => (
          <button
            key={code}
            role="radio"
            aria-checked={value === code}
            onClick={() => onChange(code)}
            className={clsx(
              "px-2 py-1 text-xs font-medium transition-colors",
              value === code
                ? "bg-ink text-paper dark:bg-paper dark:text-ink"
                : "text-ink/60 hover:bg-paper-soft dark:text-paper/60 dark:hover:bg-ink-softer"
            )}
          >
            {LANG_LABEL[code]}
          </button>
        ))}
      </div>
    </div>
  );
}
