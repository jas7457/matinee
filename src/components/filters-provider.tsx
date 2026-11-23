"use client";

import { createContext, useContext, useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DEFAULT_THRESHOLDS } from "@/lib/movie-filters";
import type { FilterOptions } from "@/lib/movies-query";
import { parsePrefs, PREF_KEYS, PREFS_COOKIE, writePrefs, type Prefs } from "@/lib/prefs";

export type ThresholdKey = "critics" | "audience" | "votes";
export const THRESHOLD_DEFAULTS: Record<ThresholdKey, number> = {
  critics: DEFAULT_THRESHOLDS.minCritics,
  audience: DEFAULT_THRESHOLDS.minAudience,
  votes: DEFAULT_THRESHOLDS.minVotes,
};

function readPrefs(): Prefs {
  const m = document.cookie.match(new RegExp(`(?:^|; )${PREFS_COOKIE}=([^;]*)`));
  try {
    return parsePrefs(m ? decodeURIComponent(m[1]) : undefined);
  } catch {
    return {};
  }
}

type Ctx = {
  options: FilterOptions;
  /** Effective params (URL on top of saved prefs). Updates instantly on interaction, before the server answers. */
  params: Record<string, string>;
  /** Matching movies / how many more match if every language were allowed. */
  total: number;
  otherLanguages: number;
  pending: boolean;
  csv: (key: string) => string[];
  /** English only unless `lang` says otherwise; [] = any language. */
  languages: string[];
  threshold: (k: ThresholdKey) => number;
  set: (key: string, value: string | null) => void;
  toggle: (key: string, current: string[], v: string) => void;
  toggleLang: (code: string) => void;
  /** Clear a set of keys at once (e.g. all "min score" sliders). */
  clear: (keys: string[]) => void;
  reset: () => void;
  /** Anything differs from the defaults (shows Reset). */
  anyActive: boolean;
};

const FiltersCtx = createContext<Ctx | null>(null);
export function useFilters() {
  const c = useContext(FiltersCtx);
  if (!c) throw new Error("useFilters outside <FiltersProvider>");
  return c;
}

/**
 * Filter state lives in the URL (shareable) and, for services / language / review-count minimums, in a cookie
 * (so the server applies it on the next visit). Every change navigates; the server re-renders the results.
 * `params` are the effective filters computed on the server.
 */
export function FiltersProvider({
  options,
  params,
  total,
  otherLanguages,
  children,
}: {
  options: FilterOptions;
  params: Record<string, string>;
  total: number;
  otherLanguages: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // Controls reflect a change immediately; they settle on the server's answer.
  const [view, setView] = useOptimistic(params);

  const value = useMemo<Ctx>(() => {
    const csv = (k: string) => (view[k] ? view[k].split(",").filter(Boolean) : []);
    const langParam = view.lang;
    const languages = langParam === undefined ? ["en"] : langParam === "all" || langParam === "" ? [] : langParam.split(",").filter(Boolean);

    function navigate(next: URLSearchParams) {
      const qs = next.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      // Same URL (e.g. only a cookie pref changed): replace() may not refetch, so refresh the server render.
      const same = target === window.location.pathname + window.location.search;
      startTransition(() => {
        setView(Object.fromEntries(next));
        if (same) router.refresh();
        else router.replace(target, { scroll: false });
      });
    }

    function apply(changes: Record<string, string | null>) {
      const next = new URLSearchParams(view);
      const prefs = readPrefs();
      let prefsChanged = false;
      for (const [key, v] of Object.entries(changes)) {
        if (v === null || v === "" || (key === "lang" && v === "en")) next.delete(key);
        else next.set(key, v);
        // Remember services + language + thresholds in this browser.
        if ((PREF_KEYS as readonly string[]).includes(key)) {
          const isDefault = key === "lang" ? v === "en" : key !== "services" && Number(v) === THRESHOLD_DEFAULTS[key as ThresholdKey];
          if (v && !isDefault) prefs[key as keyof Prefs] = v;
          else delete prefs[key as keyof Prefs];
          prefsChanged = true;
        }
      }
      if (prefsChanged) writePrefs(prefs);
      navigate(next);
    }

    const activeCount =
      csv("services").length +
      csv("types").length +
      csv("genres").length +
      (langParam !== undefined ? 1 : 0) +
      (["rt", "pop", "imdb"] as const).filter((k) => view[k]).length +
      (["critics", "audience", "votes"] as const).filter((k) => view[k] !== undefined && Number(view[k]) !== THRESHOLD_DEFAULTS[k]).length;

    return {
      options,
      params: view,
      total,
      otherLanguages,
      pending,
      csv,
      languages,
      threshold: (k) => (view[k] !== undefined && Number.isFinite(Number(view[k])) ? Number(view[k]) : THRESHOLD_DEFAULTS[k]),
      set: (key, v) => apply({ [key]: v }),
      toggle: (key, current, v) => apply({ [key]: (current.includes(v) ? current.filter((x) => x !== v) : [...current, v]).join(",") }),
      toggleLang: (code) => {
        const next = languages.includes(code) ? languages.filter((c) => c !== code) : [...languages, code];
        apply({ lang: next.length === 0 ? "all" : next.join(",") });
      },
      clear: (keys) => apply(Object.fromEntries(keys.map((k) => [k, null]))),
      reset: () => {
        writePrefs({});
        navigate(new URLSearchParams());
      },
      anyActive: activeCount > 0,
    };
  }, [view, options, total, otherLanguages, pending, pathname, router, setView]);

  return <FiltersCtx.Provider value={value}>{children}</FiltersCtx.Provider>;
}
