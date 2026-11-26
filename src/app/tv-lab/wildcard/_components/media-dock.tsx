"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Film, Tv } from "./icons";

export const BASE = "/tv-lab/wildcard";
const ITEMS = [
  { key: "movies", label: "Movies", href: `${BASE}/movies`, Icon: Film },
  { key: "tv", label: "TV", href: BASE, Icon: Tv },
] as const;

/**
 * The media switch: a small glass pill floating at the bottom of the screen, on every page, desktop and phone.
 * Movies and TV are two separate worlds, so choosing one is a mode, not a destination: it lives on its own layer,
 * above both sites' headers, and the headers only ever carry the current world's own sections.
 * It folds to icons while you read down the page, and opens again when you scroll up, hover, or tab to it.
 */
export function MediaDock() {
  const path = usePathname();
  const active: "movies" | "tv" = path.startsWith(`${BASE}/movies`) ? "movies" : "tv";
  const [folded, setFolded] = useState(false);
  const [peek, setPeek] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    last.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - last.current;
      if (y < 160) setFolded(false);
      else if (dy > 6) setFolded(true);
      else if (dy < -6) setFolded(false);
      if (Math.abs(dy) > 6) last.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const small = folded && !peek;
  return (
    <nav aria-label="Movies or TV" className="pointer-events-none fixed inset-x-0 bottom-0 z-[45] flex justify-center pb-[max(16px,env(safe-area-inset-bottom))]">
      <div
        onPointerEnter={() => setPeek(true)}
        onPointerLeave={() => setPeek(false)}
        onFocus={() => setPeek(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setPeek(false)}
        style={{ width: small ? 100 : 224 }}
        className="pointer-events-auto relative grid h-[52px] grid-cols-2 rounded-full border border-white/[0.14] bg-[rgb(18_24_52/0.58)] p-1 shadow-[0_18px_44px_-12px_rgb(0_0_0/0.75),inset_0_1px_0_rgb(255_255_255/0.08)] backdrop-blur-[22px] backdrop-saturate-[1.8] transition-[width] duration-300 ease-out-soft max-[700px]:h-[54px]"
      >
        {/* The lit segment slides to the active world. */}
        <span
          aria-hidden
          style={{ transform: active === "tv" ? "translateX(100%)" : "none" }}
          className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-white/[0.15] shadow-[0_1px_3px_rgb(0_0_0/0.4),inset_0_0_0_1px_rgb(255_255_255/0.1)] transition-transform duration-300 ease-out-soft"
        />
        {ITEMS.map(({ key, label, href, Icon }) => {
          const on = key === active;
          return (
            <Link
              key={key}
              href={href}
              aria-current={on ? "page" : undefined}
              aria-label={label === "TV" ? "TV shows" : "Movies"}
                            className={`relative z-[1] flex items-center justify-center gap-2 overflow-hidden rounded-full text-[15px] font-semibold leading-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent-hi ${on ? "text-fg" : "text-fg-3 hover:text-fg"}`}
            >
              <Icon className={`size-[18px] shrink-0 ${on ? "text-accent" : ""}`} />
              <span className={`transition-[opacity,max-width] duration-200 ${small ? "max-w-0 opacity-0" : "max-w-[60px] opacity-100"}`}>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
