"use client";

import { useEffect, useRef, useState } from "react";
import { searchPeopleAction } from "@/app/friend-actions";
import type { Person, RelState } from "@/lib/friends";
import { Search } from "../icons";
import { PersonActions } from "./person-actions";
import { PersonLink } from "./person-row";

type Result = Person & { state: RelState };

/** "Find people": type at least 2 characters of a handle or name. Debounced; the server rate-limits and returns at most 20. */
export function PeopleSearch() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    const id = ++seq.current;
    if (term.replace(/^@/, "").length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing the results when the box is emptied
      setResults(null);
      setError(null);
      return;
    }
    const t = setTimeout(async () => {
      const r = await searchPeopleAction(term).catch(() => null);
      if (id !== seq.current) return; // a newer search is in flight
      if (r?.ok) {
        setResults(r.people);
        setError(null);
      } else {
        setResults(null);
        setError(r && !r.ok ? r.error : "Something went wrong. Please try again.");
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <section aria-label="Find people" className="max-w-[640px]">
      <label className="relative block">
        <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={50}
          placeholder="Find people by name or @handle"
          aria-label="Find people by name or handle"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-11 w-full rounded-full border border-line-2 bg-bg pl-10 pr-4 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
        />
      </label>
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      {results && (
        <div className="mt-2" aria-live="polite">
          {results.length === 0 ? (
            <p className="py-4 text-sm text-fg-3">No one found. Try the exact handle, or send them your invite link.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {results.map((p) => (
                <li key={p.handle} className="flex items-center justify-between gap-3 py-3">
                  <PersonLink person={p} />
                  <PersonActions handle={p.handle} state={p.state} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
