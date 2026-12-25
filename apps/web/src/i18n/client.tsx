"use client";

import { createContext, useContext, useMemo } from "react";
import { COOKIE, makeT, type Lang } from "./core";

const LangContext = createContext<Lang>("en");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function useT() {
  const lang = useContext(LangContext);
  return useMemo(() => makeT(lang), [lang]);
}

const choose = (lang: Lang) => {
  document.cookie = `${COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
};

export function LanguageSwitch({ className = "" }: { className?: string }) {
  const { lang, tr } = useT();
  return (
    <div role="group" aria-label={tr("Language")} className={`inline-flex shrink-0 rounded-lg border border-white/10 p-0.5 text-xs font-medium ${className}`}>
      {(["es", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          title={l === "es" ? "Español" : "English"}
          aria-pressed={l === lang}
          onClick={() => l !== lang && choose(l)}
          className={`rounded-md px-2 py-1 uppercase transition-colors ${l === lang ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
