import Link from "next/link";
import { TabFilm, TabLibrary, TabSearch, TabTv } from "./icons";
import { MODES, type Mode } from "./nav";

const ITEMS = [
  { key: "movies" as const, label: "Movies", href: MODES[0].href, Icon: TabFilm },
  { key: "tv" as const, label: "TV", href: MODES[1].href, Icon: TabTv },
  { key: "search" as const, label: "Search", href: "/search", Icon: TabSearch },
  { key: "library" as const, label: "Library", href: "/library", Icon: TabLibrary },
];

/** Phone only (hidden from 701px): the primary nav as an iOS-style tab bar. The active mode is marked with the coral hairline above it. */
export function BottomBar({ mode }: { mode: Mode | null }) {
  return (
    <>
      {/* Keeps the footer clear of the bar. */}
      <div aria-hidden className="h-[calc(58px+env(safe-area-inset-bottom))] min-[701px]:hidden" />
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-[rgb(9_13_32/0.82)] pb-[env(safe-area-inset-bottom)] backdrop-blur-[20px] backdrop-saturate-[1.8] min-[701px]:hidden">
        <ul className="mx-auto grid h-[58px] max-w-[480px] grid-cols-4">
          {ITEMS.map(({ key, label, href, Icon }) => {
            const on = mode === key;
            return (
              <li key={key}>
                <Link href={href} aria-current={on ? "page" : undefined} className={`relative flex h-full flex-col items-center justify-center gap-[3px] text-[11px] font-medium transition-colors ${on ? "text-fg" : "text-fg-3 active:text-fg"}`}>
                  {on && <i aria-hidden className="absolute inset-x-[30%] top-[-1px] h-0.5 rounded-full bg-accent" />}
                  <Icon className="size-[22px]" strokeWidth={on ? 1.9 : 1.5} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

