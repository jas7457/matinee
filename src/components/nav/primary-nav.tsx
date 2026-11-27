"use client";

import Link from "next/link";
import { PRIMARY_TABS, type Tab } from "@/lib/nav";
import { useCurrentTab } from "./use-nav";

/**
 * Header tabs, "Movies  TV  Library" (desktop only; phones use the bottom bar). The current side is white with the accent underline,
 * the other muted.
 * `tab` is null while the pathname is unknown (the static shell of a dynamic page): nothing is marked current yet.
 */
export function PrimaryNav({ tab }: { tab: Tab | null }) {
  return (
    <nav aria-label="Primary" className="flex items-center gap-8 whitespace-nowrap text-[16px] font-semibold max-[700px]:hidden">
      {PRIMARY_TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={tab === t.key ? "page" : undefined}
          className={`relative py-2 transition-colors ${tab === t.key ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-3 hover:text-fg"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** The live version: reads the URL. */
export function LivePrimaryNav() {
  return <PrimaryNav tab={useCurrentTab()} />;
}
