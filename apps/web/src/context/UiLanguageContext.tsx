import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { dictionaries, type Dictionary, type UiLanguage } from "../i18n/dictionaries.js";

interface UiLanguageContextValue {
  language: UiLanguage;
  setLanguage: (lang: UiLanguage) => void;
  t: Dictionary;
}

const UiLanguageContext = createContext<UiLanguageContextValue | null>(null);

const STORAGE_KEY = "text-to-sql:ui-language";

function getInitial(): UiLanguage {
  if (typeof window === "undefined") return "en";
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === "hi" || stored === "mr" ? stored : "en";
}

export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<UiLanguage>(getInitial);

  const setLanguage = (lang: UiLanguage) => {
    setLanguageState(lang);
    window.localStorage.setItem(STORAGE_KEY, lang);
  };

  const value = useMemo<UiLanguageContextValue>(
    () => ({ language, setLanguage, t: dictionaries[language] }),
    [language]
  );

  return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}

export function useUiLanguage(): UiLanguageContextValue {
  const ctx = useContext(UiLanguageContext);
  if (!ctx) throw new Error("useUiLanguage must be used within UiLanguageProvider");
  return ctx;
}
