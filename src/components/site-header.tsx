import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-7xl items-end justify-between gap-4 px-4 pt-6 sm:px-6">
        <Link href="/" className="group pb-3">
          <span className="whitespace-nowrap font-display text-2xl leading-none tracking-tight sm:text-3xl">
            Watch <em className="text-amber">Tonight</em>
          </span>
          <span className="mt-1 hidden font-mono text-[10px] uppercase tracking-[0.25em] text-dim sm:block">
            New 2026 movies · available now in the US
          </span>
        </Link>
        <nav aria-label="Primary" className="flex gap-0 whitespace-nowrap font-mono text-[10px] uppercase tracking-wider sm:gap-1 sm:text-xs sm:tracking-widest">
          <Link
            href="/"
            aria-current="page"
            className="border-b-2 border-amber px-2 pb-3 sm:px-3 text-cream"
          >
            At Home
          </Link>
          <span
            aria-disabled="true"
            title="Coming soon"
            className="flex cursor-not-allowed items-center gap-1.5 border-b-2 border-transparent px-2 pb-3 sm:gap-2 sm:px-3 text-dim/60"
          >
            In Theaters
            <span className="hidden rounded-sm border border-line px-1 py-px text-[9px] tracking-wider sm:inline">soon</span>
          </span>
        </nav>
      </div>
    </header>
  );
}
