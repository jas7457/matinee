import Link from "next/link";
import { Wordmark } from "./wordmark";

export function SiteHeader() {
  return (
    <header className="wrap flex h-[60px] items-center gap-5 min-[701px]:h-[72px] min-[701px]:gap-9">
      <Link href="/" aria-label="Matinee home" className="pt-0.5">
        <Wordmark className="text-[32px] min-[701px]:text-4xl" />
      </Link>
      <nav aria-label="Primary" className="flex items-center gap-[18px] text-sm font-medium min-[701px]:gap-[26px] min-[701px]:text-[15px]">
        <Link href="/" aria-current="page" className="relative py-2 text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent">
          At Home
        </Link>
        <span aria-disabled="true" title="Coming soon" className="inline-flex cursor-default items-center gap-2 text-fg-3">
          In Theaters
          <small className="hidden rounded-md border border-line-2 px-1.5 py-1 text-[11px] font-medium leading-none min-[701px]:inline">Soon</small>
        </span>
      </nav>
      <p className="ml-auto hidden font-serif text-[19px] italic leading-none text-fg-3 min-[1181px]:block">New movies to watch at home, tonight.</p>
    </header>
  );
}
