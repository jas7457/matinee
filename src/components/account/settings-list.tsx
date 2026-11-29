import Link from "next/link";
import { ChevronRight } from "../icons";
import { SETTINGS_SECTIONS, settingsHref, settingsStatus, type SettingsStatusInput } from "@/lib/settings-sections";
import { SETTINGS_ICONS } from "./settings-icons";

/** Phones: `/settings` is this list (iOS Settings): icon, title, a one-line status, chevron. Hidden from 701px, where the sidebar replaces it. */
export function SettingsList({ status }: { status: SettingsStatusInput }) {
  const lines = settingsStatus(status);
  return (
    <div className="min-[701px]:hidden">
      <h1 className="mb-4 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em]">Settings</h1>
      <ul className="divide-y divide-line border-y border-line">
        {SETTINGS_SECTIONS.map((s) => {
          const Icon = SETTINGS_ICONS[s.slug];
          return (
            <li key={s.slug}>
              <Link href={settingsHref(s.slug)} className="flex min-h-[60px] items-center gap-3.5 py-2.5 active:bg-white/[0.04]">
                <Icon aria-hidden strokeWidth={1.5} className="size-[22px] shrink-0 text-fg-3" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-medium leading-snug">{s.title}</span>
                  <span className="block truncate text-[14px] leading-snug text-fg-3">{lines[s.slug]}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-fg-3" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
