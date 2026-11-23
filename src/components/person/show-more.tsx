"use client";

import { Children, useState, type ReactNode } from "react";

/** The first `first` children, then a "Show all N" text button that reveals the rest at once (all are already in the page). */
export function ShowMore({ first, className, children }: { first: number; className?: string; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const items = Children.toArray(children);
  const extra = items.length > first;
  return (
    <>
      <div className={className}>{all ? items : items.slice(0, first)}</div>
      {extra && (
        <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="btn btn-text -ml-1 mt-4">
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}
