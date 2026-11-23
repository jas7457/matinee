"use client";

import { useEffect, useState } from "react";
import { normalizeQuery, type SearchResponse } from "@/lib/search";

export type Typeahead = {
  /** Normalized query ("" when the text isn't searchable yet: under 2 characters). */
  q: string;
  loading: boolean;
  error: string | null;
  data: SearchResponse | null;
};

const DEBOUNCE_MS = 200;

/**
 * Type-ahead data for the text in a search box: waits 200 ms after the last keystroke, asks `/api/search`, and aborts the
 * request when the text changes again (so a slow answer for "od" never overwrites the one for "odyssey"). Answers (and errors) are kept
 * for the session, so backspacing is instant and a failing query isn't retried on every keystroke.
 */
export function useTypeahead(text: string): Typeahead {
  const q = normalizeQuery(text) ?? "";
  const key = q.toLowerCase();
  const [answers, setAnswers] = useState<Record<string, SearchResponse | { error: string }>>({});
  const answer = key ? answers[key] : undefined;

  useEffect(() => {
    if (!key || answers[key]) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const body = (await res.json().catch(() => null)) as (SearchResponse & { error?: string }) | null;
        if (!res.ok || !body) {
          setAnswers((a) => ({ ...a, [key]: { error: body?.error ?? "Search is unavailable right now." } }));
          return;
        }
        setAnswers((a) => ({ ...a, [key]: body }));
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        setAnswers((a) => ({ ...a, [key]: { error: "Search is unavailable right now." } }));
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // `answers` is read only to skip a fetch we already have; re-running on every answer would cancel nothing useful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, q]);

  if (!key) return { q: "", loading: false, error: null, data: null };
  if (!answer) return { q, loading: true, error: null, data: null };
  if ("error" in answer) return { q, loading: false, error: answer.error, data: null };
  return { q, loading: false, error: null, data: answer };
}
