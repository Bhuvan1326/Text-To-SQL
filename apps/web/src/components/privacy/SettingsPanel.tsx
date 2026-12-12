import { useTheme } from "../../context/ThemeContext.js";
import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";

export function SettingsPanel() {
  const { language, setLanguage } = useUiLanguage();
  const { theme, toggleTheme } = useTheme();
  const { session } = useWorkspace();

  return (
    <div className="space-y-5">
      <h2 className="font-display text-lg font-medium text-ink dark:text-paper">Settings</h2>

      <section className="rounded-xl border border-ink-line/15 p-4 dark:border-paper-line/10">
        <h3 className="text-sm font-medium text-ink dark:text-paper">Appearance</h3>
        <div className="mt-2 flex items-center justify-between text-sm">
          <span className="text-ink/60 dark:text-paper/60">Theme</span>
          <button
            onClick={toggleTheme}
            className="rounded-md border border-ink-line/25 px-3 py-1 font-medium dark:border-paper-line/20"
          >
            {theme === "dark" ? "Dark" : "Light"}
          </button>
        </div>
        <div className="mt-2 flex items-center justify-between text-sm">
          <span className="text-ink/60 dark:text-paper/60">Interface language</span>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "mr")}
            className="rounded-md border border-ink-line/25 bg-transparent px-2 py-1 dark:border-paper-line/20"
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="mr">मराठी</option>
          </select>
        </div>
      </section>

      <section className="rounded-xl border border-ink-line/15 p-4 dark:border-paper-line/10">
        <h3 className="text-sm font-medium text-ink dark:text-paper">AI provider</h3>
        <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">
          {session.data?.cloudAiEnabled
            ? "A cloud AI provider is configured by this Text-To-SQL deployment for query generation."
            : "Cloud AI is disabled for this deployment."}
        </p>
        <p className="mt-2 text-xs text-ink/40 dark:text-paper/40">
          The specific provider (Anthropic, an OpenAI-compatible endpoint, or a local Ollama model)
          is set by whoever deployed this Text-To-SQL instance via server configuration, not per
          session.
        </p>
      </section>

      <p className="text-xs text-ink/40 dark:text-paper/40">
        Query history and saved per-account preferences are not available in this build — see the
        project's implementation audit for current status.
      </p>
    </div>
  );
}
