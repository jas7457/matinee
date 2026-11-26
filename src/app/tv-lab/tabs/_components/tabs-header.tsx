import Link from "next/link";
import { HeaderSearch } from "@/components/search/header-search";
import { Wordmark } from "@/components/wordmark";
import { Bell } from "./icons";
import { MODES, type Mode } from "./nav";

/** Signed-in look (static in the mockup): the bell shows from 701px up (on a phone it lives in the avatar menu), then the avatar. */
function Account() {
  return (
    <div className="flex items-center gap-1.5">
      <span aria-label="Notifications" className="relative grid size-9 place-items-center rounded-full text-fg-2 max-[700px]:hidden">
        <Bell className="size-[19px]" />
      </span>
      <span aria-label="Account menu" className="grid size-9 shrink-0 place-items-center rounded-full bg-[hsl(214_40%_62%)] text-sm font-semibold text-black/80 ring-1 ring-white/15">
        JW
      </span>
    </div>
  );
}

/**
 * Direction B: the header's primary nav is the mode, "Movies  TV". From 701px it sits next to the wordmark (active = coral
 * underline, as before); on a phone it moves to the bottom tab bar, so the header is just the wordmark and the avatar.
 * `overlay` / `accent`: as on the real header (show page floats over the artwork and takes the poster accent).
 */
export function TabsHeader({ mode, overlay = false, accent }: { mode: Mode; overlay?: boolean; accent?: string }) {
  return (
    <header style={accent ? ({ "--accent": accent } as React.CSSProperties) : undefined} className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-3 min-[701px]:h-[72px] min-[701px]:gap-10">
        <Link href={mode === "tv" ? "/tv-lab/tabs" : "/tv-lab/tabs/movies"} aria-label="Matinee home" className="pt-0.5">
          <Wordmark className="text-[32px] min-[701px]:text-4xl" />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-8 whitespace-nowrap text-[16px] font-semibold max-[700px]:hidden">
          {MODES.map((m) => (
            <Link
              key={m.key}
              href={m.href}
              aria-current={mode === m.key ? "page" : undefined}
              className={`relative py-2 transition-colors ${mode === m.key ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-3 hover:text-fg"}`}
            >
              {m.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2 [&>*]:ml-0!">
          <div className="max-[700px]:hidden">
            <HeaderSearch />
          </div>
          <Account />
        </div>
      </div>
    </header>
  );
}
