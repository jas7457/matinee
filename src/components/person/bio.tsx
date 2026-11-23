"use client";

import { useEffect, useRef, useState } from "react";

/** The biography, clamped to a few lines with "Read more" (only when it actually overflows). Plain text only. */
export function Bio({ paragraphs }: { paragraphs: string[] }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && !open) setOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [paragraphs, open]);
  if (!paragraphs.length) return null;
  return (
    <div>
      <div ref={box} id="bio" className={`max-w-[70ch] space-y-3 text-pretty text-[16px] leading-[1.62] text-fg/90 min-[701px]:text-[17px] ${open ? "" : "line-clamp-5"}`}>
        {paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {(overflows || open) && (
        <button type="button" aria-expanded={open} aria-controls="bio" onClick={() => setOpen((o) => !o)} className="btn btn-text -ml-1 mt-2">
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}
