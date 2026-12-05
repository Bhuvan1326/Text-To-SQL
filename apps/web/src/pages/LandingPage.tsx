import { EXECUTABLE_DIALECTS, SUPPORTED_DIALECTS, SUPPORTED_LANGUAGES } from "@querypilot/shared";
import { ArrowRight, Database, FileText, Languages, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

import { CodeDisplay } from "../components/common/CodeDisplay.js";
import { Seal } from "../components/seal/Seal.js";
import { useUiLanguage } from "../context/UiLanguageContext.js";

const DIALECT_LABELS: Record<string, string> = {
  sqlite: "SQLite",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  oracle: "Oracle",
  mssql: "SQL Server",
  mongodb: "MongoDB"
};

const LANG_LABELS: Record<string, string> = {
  en: "English",
  hi: "हिन्दी · Hindi",
  mr: "मराठी · Marathi"
};

export function LandingPage() {
  const { t } = useUiLanguage();

  return (
    <div className="grain">
      {/* ---------- Hero ---------- */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pt-20">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="mb-3 font-mono text-xs uppercase tracking-wide text-seal-dark dark:text-seal">
              {t.landing.eyebrow}
            </p>
            <h1 className="text-balance font-display text-4xl font-medium leading-[1.08] tracking-tight text-ink dark:text-paper sm:text-5xl">
              {t.landing.heroTitle}
            </h1>
            <p className="mt-4 max-w-lg text-lg leading-relaxed text-ink/70 dark:text-paper/70">
              {t.landing.heroSubtitle}
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-seal-soft px-3 py-1 text-sm font-medium text-seal-dark dark:bg-seal-dark/20 dark:text-seal">
              <ShieldCheck size={14} />
              {t.landing.heroNote}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/workspace"
                className="inline-flex items-center gap-2 rounded-lg bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5 dark:bg-seal dark:text-ink"
              >
                {t.landing.ctaStart}
                <ArrowRight size={16} />
              </Link>
              <a
                href="#security"
                className="inline-flex items-center gap-2 rounded-lg border border-ink-line/30 px-5 py-2.5 text-sm font-medium text-ink hover:bg-paper-soft dark:border-paper-line/25 dark:text-paper dark:hover:bg-ink-softer"
              >
                {t.landing.ctaLearn}
              </a>
            </div>
          </div>

          {/* Hero demo card: the seal stamping motif, applied to the product's actual behavior */}
          <div className="relative">
            <div className="rounded-2xl border border-ink-line/15 bg-paper-softer p-5 shadow-panel dark:border-paper-line/10 dark:bg-ink-softer">
              <p className="mb-3 font-mono text-xs text-ink/40 dark:text-paper/40">
                Show the top 10 employees by salary.
              </p>
              <CodeDisplay
                ariaLabel="Example generated query"
                code={"SELECT name, salary\nFROM employees\nORDER BY salary DESC\nLIMIT 10"}
              />
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-ink/40 dark:text-paper/40">
                  Generated · not yet executed
                </span>
                <Seal state="validated" label="Validated · read-only" animate size="md" />
              </div>
            </div>
            <div
              aria-hidden="true"
              className="absolute -right-6 -top-6 hidden h-24 w-24 rounded-full border-4 border-dashed border-seal/20 sm:block"
            />
          </div>
        </div>
      </section>

      {/* ---------- Modes ---------- */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="font-display text-2xl font-medium text-ink dark:text-paper">
          {t.landing.modesTitle}
        </h2>
        <p className="mt-1 text-ink/60 dark:text-paper/60">{t.landing.modesSubtitle}</p>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <ModeCard
            icon={<FileText size={20} />}
            title={t.modes.generator}
            body={t.modes.generatorDesc}
          />
          <ModeCard
            icon={<ShieldCheck size={20} />}
            title={t.modes.schemaOnly}
            body={t.modes.schemaOnlyDesc}
          />
          <ModeCard
            icon={<Database size={20} />}
            title={t.modes.privateExecution}
            body={t.modes.privateExecutionDesc}
          />
        </div>
      </section>

      {/* ---------- Security ---------- */}
      <section
        id="security"
        className="border-y border-ink-line/10 bg-paper-soft py-14 dark:border-paper-line/10 dark:bg-ink-softer/40"
      >
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
          <Seal state="validated" size="lg" />
          <h2 className="mt-4 font-display text-2xl font-medium text-ink dark:text-paper">
            {t.landing.securityTitle}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-ink/70 dark:text-paper/70">
            {t.landing.securityBody}
          </p>
        </div>
      </section>

      {/* ---------- Languages & dialects ---------- */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 sm:grid-cols-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-medium text-ink dark:text-paper">
              <Languages size={18} className="text-slate" />
              {t.landing.languagesTitle}
            </h3>
            <ul className="mt-3 space-y-2">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <li
                  key={lang}
                  className="rounded-lg border border-ink-line/15 px-3 py-2 text-sm dark:border-paper-line/10"
                >
                  {LANG_LABELS[lang]}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-medium text-ink dark:text-paper">
              <Database size={18} className="text-slate" />
              {t.landing.dialectsTitle}
            </h3>
            <ul className="mt-3 space-y-2">
              {SUPPORTED_DIALECTS.map((d) => (
                <li
                  key={d}
                  className="flex items-center justify-between rounded-lg border border-ink-line/15 px-3 py-2 text-sm dark:border-paper-line/10"
                >
                  <span>{DIALECT_LABELS[d]}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      EXECUTABLE_DIALECTS.includes(d)
                        ? "bg-seal-soft text-seal-dark dark:bg-seal-dark/20 dark:text-seal"
                        : "bg-ink/5 text-ink/40 dark:bg-paper/10 dark:text-paper/40"
                    }`}
                  >
                    {EXECUTABLE_DIALECTS.includes(d) ? "generate + execute" : "generate only"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 pb-20 pt-4 text-center sm:px-6">
        <Link
          to="/workspace"
          className="inline-flex items-center gap-2 rounded-lg bg-ink px-6 py-3 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5 dark:bg-seal dark:text-ink"
        >
          {t.nav.start}
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  );
}

function ModeCard({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-ink-line/15 bg-paper-softer p-5 dark:border-paper-line/10 dark:bg-ink-softer">
      <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-seal-soft text-seal-dark dark:bg-seal-dark/20 dark:text-seal">
        {icon}
      </div>
      <h3 className="font-display text-base font-medium text-ink dark:text-paper">{title}</h3>
      <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">{body}</p>
    </div>
  );
}
