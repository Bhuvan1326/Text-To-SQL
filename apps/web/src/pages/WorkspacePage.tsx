import { useState } from "react";

import { LoadingBlock, ErrorState } from "../components/common/States.js";
import { ConnectionPanel } from "../components/connection/ConnectionPanel.js";
import { DialectSelector } from "../components/dialect/DialectSelector.js";
import { Sidebar, type SidebarSection } from "../components/layout/Sidebar.js";
import { ModeSelector } from "../components/mode/ModeSelector.js";
import { PrivacyPanel } from "../components/privacy/PrivacyPanel.js";
import { SettingsPanel } from "../components/privacy/SettingsPanel.js";
import { GenerationResult } from "../components/query/GenerationResult.js";
import { QueryEditor } from "../components/query/QueryEditor.js";
import { ChartPanel } from "../components/results/ChartPanel.js";
import { SchemaExplorer } from "../components/schema/SchemaExplorer.js";
import { SchemaInput } from "../components/schema/SchemaInput.js";
import { useUiLanguage } from "../context/UiLanguageContext.js";
import { useWorkspace } from "../context/WorkspaceContext.js";

export function WorkspacePage() {
  const { t } = useUiLanguage();
  const { session, generation, execution } = useWorkspace();
  const [section, setSection] = useState<SidebarSection>("mode");

  if (session.loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <LoadingBlock label={t.common.loading} />
      </div>
    );
  }

  if (session.error || !session.data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorState message={session.error ?? t.common.error} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
      <Sidebar active={section} onSelect={setSection} />

      <main className="min-w-0 flex-1 space-y-6">
        {section === "mode" && (
          <section aria-labelledby="mode-heading" className="space-y-4">
            <h1
              id="mode-heading"
              className="font-display text-xl font-medium text-ink dark:text-paper"
            >
              {t.sidebar.mode}
            </h1>
            <ModeSelector />

            <div className="rounded-xl border border-ink-line/20 bg-paper-softer p-4 dark:border-paper-line/15 dark:bg-ink-softer">
              <DialectSelector />
              <p className="mt-2 text-xs text-ink/50 dark:text-paper/50">
                {t.schema.connectionOptional}
              </p>
            </div>

            <h2 className="font-display text-lg font-medium text-ink dark:text-paper">
              {t.query.title}
            </h2>
            <QueryEditor />

            {generation.error && <ErrorState message={generation.error} />}
            {generation.data && (
              <div className="rounded-xl border border-ink-line/20 bg-paper-softer p-4 dark:border-paper-line/15 dark:bg-ink-softer">
                <GenerationResult onExecuted={() => setSection("mode")} />
              </div>
            )}

            {execution.error && <ErrorState message={execution.error} />}
            {execution.data && (
              <div>
                <h2 className="mb-2 font-display text-lg font-medium text-ink dark:text-paper">
                  {t.results.title}
                </h2>
                <ChartPanel result={execution.data} />
              </div>
            )}
          </section>
        )}

        {section === "schema" && (
          <section aria-labelledby="schema-heading" className="space-y-4">
            <h1
              id="schema-heading"
              className="font-display text-xl font-medium text-ink dark:text-paper"
            >
              {t.schema.title}
            </h1>
            <ConnectionPanel />
            <SchemaInput />
            <SchemaExplorer />
          </section>
        )}

        {section === "privacy" && <PrivacyPanel />}
        {section === "settings" && <SettingsPanel />}
      </main>
    </div>
  );
}
