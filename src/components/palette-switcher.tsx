"use client";

import { useState } from "react";
import { applyPalette, PALETTES, type PaletteName } from "@/lib/palettes";

/** Footer palette picker: same effect as `?palette=<name>` (attribute on <html> + cookie), without a reload. */
export function PaletteSwitcher() {
  const [current, setCurrent] = useState<string | null>(null);
  function pick(name: PaletteName) {
    applyPalette(name);
    setCurrent(name);
  }
  return (
    <nav aria-label="Color palette" className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <span>Palette</span>
      {PALETTES.map((p) => (
        <button
          key={p.name}
          type="button"
          onClick={() => pick(p.name)}
          aria-pressed={current === p.name}
          className={`inline-flex items-center gap-2 rounded-md transition-colors hover:text-fg ${current === p.name ? "text-fg" : "text-fg-2"}`}
        >
          <span className="flex -space-x-1" aria-hidden>
            {p.swatches.map((c) => (
              <i key={c} className="size-3 rounded-full ring-1 ring-black/40" style={{ background: c }} />
            ))}
          </span>
          {p.label}
        </button>
      ))}
    </nav>
  );
}
