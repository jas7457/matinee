import Link from "next/link";
import { MODES, SECTIONS, type Mode } from "./nav";

/** Movies' "Now / Coming soon" switch, as in the real page title (the site's Segmented look; static here). */
function NowSwitch() {
  return (
    <div role="radiogroup" aria-label="View" className="inline-flex rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]">
      {["Now", "Coming soon"].map((l, i) => (
        <span key={l} role="radio" aria-checked={i === 0} className={`grid h-[30px] place-items-center whitespace-nowrap rounded-[9px] px-3.5 text-[13px] font-medium ${i === 0 ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2"}`}>
          {l}
        </span>
      ))}
    </div>
  );
}

/**
 * The page title area, one level below the header: the mode's sections as large title tabs (the current one is the H1,
 * the others sit muted beside it, like Apple Music / the App Store), then a one-line description.
 * Movies keep their "Now / Coming soon" switch on the right; TV's third section ("Coming soon") replaces it.
 */
export function SectionTabs({ mode, active }: { mode: Mode; active: string }) {
  const sections = SECTIONS[mode];
  const cur = sections.find((s) => s.key === active) ?? sections[0];
  return (
    <div className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <nav aria-label={`${MODES.find((m) => m.key === mode)!.label} sections`} className="no-scrollbar -mx-1 flex min-w-0 items-baseline gap-5 overflow-x-auto px-1 min-[701px]:gap-8">
          {sections.map((s) =>
            s.key === cur.key ? (
              <h1 key={s.key} aria-current="page" className="shrink-0 whitespace-nowrap text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[20px]">
                {s.label}
              </h1>
            ) : (
              <Link key={s.key} href={s.href} className="shrink-0 whitespace-nowrap text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] text-fg-3 transition-colors hover:text-fg-2 max-[700px]:text-[20px]">
                {s.label}
              </Link>
            ),
          )}
        </nav>
        {mode === "movies" && <NowSwitch />}
      </div>
      <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{cur.blurb}</p>
    </div>
  );
}
