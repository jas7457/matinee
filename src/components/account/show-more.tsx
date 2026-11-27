"use client";

import { Children, useState } from "react";

/** "Show all N …" / "Show fewer" text button under a trimmed list. */
export function MoreToggle({ open, onToggle, total, noun }: { open: boolean; onToggle: () => void; total: number; noun: string }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="hit press btn btn-text mt-3 h-9 px-0">
      {open ? "Show fewer" : `Show all ${total} ${noun}`}
    </button>
  );
}

/** A list that shows its first `limit` children and reveals the rest on demand (children can be server-rendered). */
export function ExpandList({ limit, noun, className, children }: { limit: number; noun: string; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const items = Children.toArray(children);
  const trimmed = items.length > limit;
  return (
    <>
      <ul className={className}>{open || !trimmed ? items : items.slice(0, limit)}</ul>
      {trimmed && <MoreToggle open={open} onToggle={() => setOpen((o) => !o)} total={items.length} noun={noun} />}
    </>
  );
}
