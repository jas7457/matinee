"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft } from "../icons";
import { SETTINGS_ICONS } from "./settings-icons";
import { sectionOfPath, SETTINGS_SECTIONS, settingsHref } from "@/lib/settings-sections";

/**
 * Desktop (wider than 700px): the sticky sidebar of Settings pages, the current one highlighted. `/settings` itself shows Account there.
 * Phones don't get it: they have the list at `/settings` (settings-list.tsx) and a "‹ Settings" link on each page.
 */
export function SettingsSidebar() {
  const current = sectionOfPath(usePathname());
  return (
    <nav aria-label="Settings" className="sticky top-[calc(var(--stick-top)+24px)] self-start phone:hidden">
      <p className="mb-2 px-3 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">Settings</p>
      <ul className="grid gap-0.5">
        {SETTINGS_SECTIONS.map((s) => {
          const Icon = SETTINGS_ICONS[s.slug];
          const on = s.slug === current;
          return (
            <li key={s.slug}>
              <Link
                href={settingsHref(s.slug)}
                aria-current={on ? "page" : undefined}
                className={`flex h-10 items-center gap-3 rounded-[11px] px-3 text-[15px] transition-colors ${on ? "bg-white/[0.08] font-medium text-fg" : "text-fg-2 hover:bg-white/[0.05] hover:text-fg"}`}
              >
                <Icon aria-hidden strokeWidth={1.5} className={`size-[18px] shrink-0 ${on ? "text-fg" : "text-fg-3"}`} />
                {s.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Phone: "‹ Settings" above a section page, back to the list. Not shown on the list itself, nor on desktop, nor in the installed app, where
 * the header's ‹ Back already does this (it steps back through history, and a deep link falls back to `/settings`); having both made the list
 * → page → "‹ Settings" → page loop grow the history.
 */
export function SettingsBackLink() {
  const path = usePathname().replace(/\/$/, "");
  if (path === "/settings") return null;
  return (
    <Link href="/settings" className="-ml-1.5 mb-1 mt-3 inline-flex h-11 items-center gap-0.5 pr-3 text-[16px] text-accent wide:hidden standalone:hidden">
      <ChevronLeft className="size-[22px]" strokeWidth={1.75} />
      Settings
    </Link>
  );
}
