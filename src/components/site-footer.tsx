import Link from "next/link";
import { Suspense } from "react";
import { selectableCountries } from "@/lib/countries";
import { FooterCountry } from "./footer-country";
import { Wordmark } from "./wordmark";

const link = "hit press text-fg-3 transition-colors hover:text-fg";

/**
 * Wordmark, three links and the JustWatch line. The footer is on every page, so the watch-provider logos on cards and lists are always
 * attributed (TMDB: "you must attribute the source of the data as JustWatch"). The other providers' attributions live on /credits.
 */
export function SiteFooter() {
  return (
    <footer className="wrap relative mt-14 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-line py-8 text-[13px] text-fg-3 min-[701px]:mt-16 min-[701px]:pb-12">
      <Wordmark className="text-[24px] text-fg-2" dot="size-1.5" />
      <nav aria-label="Footer" className="flex items-center gap-5">
        <Link href="/credits" className={link}>
          Credits
        </Link>
        <Link href="/privacy" className={link}>
          Privacy
        </Link>
        <Link href="/terms" className={link}>
          Terms
        </Link>
      </nav>
      {selectableCountries().length > 1 && (
        <Suspense fallback={null}>
          <FooterCountry />
        </Suspense>
      )}
      <p className="basis-full text-[12px] text-fg-3">
        Streaming data provided by{" "}
        <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className={link}>
          JustWatch
        </a>
      </p>
    </footer>
  );
}
