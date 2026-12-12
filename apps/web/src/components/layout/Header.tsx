import clsx from "clsx";
import { Moon, Sun } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { useTheme } from "../../context/ThemeContext.js";
import { useUiLanguage } from "../../context/UiLanguageContext.js";

import { SealMark } from "./SealMark.js";

const UI_LANGS: Array<{ code: "en" | "hi" | "mr"; label: string }> = [
  { code: "en", label: "EN" },
  { code: "hi", label: "हि" },
  { code: "mr", label: "मर" }
];

export function Header() {
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useUiLanguage();
  const location = useLocation();
  const isWorkspace = location.pathname.startsWith("/workspace");

  return (
    <header className="sticky top-0 z-40 border-b border-ink-line/10 bg-paper/85 backdrop-blur dark:border-paper-line/10 dark:bg-ink/85">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2">
          <SealMark size={26} />
          <span className="font-display text-lg font-medium tracking-tight">Text-To-SQL</span>
        </Link>

        <nav className="flex items-center gap-3">
          {!isWorkspace && (
            <Link
              to="/workspace"
              className="hidden rounded-lg bg-ink px-4 py-1.5 text-sm font-medium text-paper hover:bg-ink-soft dark:bg-seal dark:text-ink dark:hover:bg-seal-dark sm:inline-flex"
            >
              {t.nav.start}
            </Link>
          )}

          <div
            role="group"
            aria-label="Interface language"
            className="flex overflow-hidden rounded-lg border border-ink-line/30 text-xs font-medium dark:border-paper-line/20"
          >
            {UI_LANGS.map((l) => (
              <button
                key={l.code}
                onClick={() => setLanguage(l.code)}
                aria-pressed={language === l.code}
                className={clsx(
                  "px-2.5 py-1.5 transition-colors",
                  language === l.code
                    ? "bg-ink text-paper dark:bg-paper dark:text-ink"
                    : "text-ink/60 hover:bg-paper-soft dark:text-paper/60 dark:hover:bg-ink-softer"
                )}
              >
                {l.label}
              </button>
            ))}
          </div>

          <button
            onClick={toggleTheme}
            aria-label={theme === "dark" ? t.common.lightMode : t.common.darkMode}
            className="rounded-lg border border-ink-line/30 p-2 text-ink hover:bg-paper-soft dark:border-paper-line/20 dark:text-paper dark:hover:bg-ink-softer"
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </nav>
      </div>
    </header>
  );
}
