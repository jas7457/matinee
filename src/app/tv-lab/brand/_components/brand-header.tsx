import Link from "next/link";
import { Bell, Search } from "@/components/icons";
import { Wordmark } from "@/components/wordmark";
import { MODES, type Mode } from "./mode";
import { ModeSwitch } from "./mode-switch";

/** Signed-in look of the real header's right side (search, bell, account), static: this is a mockup. */
function HeaderEnd({ mode }: { mode: Mode }) {
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap min-[701px]:gap-2">
      <button type="button" aria-label={MODES[mode].search} className="grid size-10 place-items-center rounded-full transition-colors hover:bg-white/[0.08] min-[701px]:hidden">
        <Search className="size-5 text-fg-2" />
      </button>
      <label className="relative hidden items-center min-[701px]:flex">
        <Search className="pointer-events-none absolute left-4 size-[18px]" />
        <input
          type="search"
          placeholder={MODES[mode].search}
          aria-label={MODES[mode].search}
          className="h-11 w-[207px] rounded-full border border-line-2 bg-white/[0.03] pl-11 pr-4 text-[15px] text-fg outline-none transition-[width,border-color] placeholder:text-fg-3 focus:w-[300px] focus:border-line-3"
        />
      </label>
      <button type="button" aria-label="Notifications" className="relative grid size-10 place-items-center rounded-full transition-colors hover:bg-white/[0.08]">
        <Bell className="size-5 text-fg-2" />
      </button>
      <button type="button" aria-label="Account" className="grid size-9 place-items-center rounded-full bg-gradient-to-br from-[#7d8cff] to-[#b04dff] text-sm font-semibold text-white">
        J
      </button>
    </div>
  );
}

function Tabs({ mode, active, className = "" }: { mode: Mode; active: string | null; className?: string }) {
  return (
    <nav aria-label="Primary" className={`flex items-center whitespace-nowrap text-sm font-medium min-[701px]:text-[15px] ${className}`}>
      {MODES[mode].nav.map((n) => (
        <Link
          key={n.key}
          href={n.href}
          aria-current={active === n.key ? "page" : undefined}
          className={`relative py-2 transition-colors ${active === n.key ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-fg-2 hover:text-fg"}`}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Direction C: the mode lives in the brand. "Matinee." goes home to the current mode; the pill beside it says which world you are
 * in and switches. Everything else is as calm as today: section links beside the brand on desktop; on a phone the brand, pill,
 * search and account fit one row and the two section links drop to a quiet row below (list pages only; on detail pages
 * the hero artwork gets the room).
 * `overlay`: floats over a detail page's hero artwork.
 */
export function BrandHeader({ mode, active = null, overlay = false, tabsOnPhone = true }: { mode: Mode; active?: string | null; overlay?: boolean; tabsOnPhone?: boolean }) {
  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/65 via-black/30 to-transparent pb-5" : ""}>
      <div className="wrap flex h-[60px] items-center gap-3 min-[701px]:h-[72px] min-[701px]:gap-5">
        <Link href={MODES[mode].home} aria-label={`Matinee ${MODES[mode].name}, home`} className="pt-0.5">
          <Wordmark className="text-[30px] min-[701px]:text-4xl" />
        </Link>
        <ModeSwitch mode={mode} />
        <Tabs mode={mode} active={active} className="ml-4 hidden gap-[26px] min-[701px]:flex" />
        <HeaderEnd mode={mode} />
      </div>
      {tabsOnPhone && (
        <div className="wrap min-[701px]:hidden">
          <Tabs mode={mode} active={active} className="gap-7 border-b border-line" />
        </div>
      )}
    </header>
  );
}
