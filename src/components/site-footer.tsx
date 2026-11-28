import Link from "next/link";
import { Wordmark } from "./wordmark";

const link = "hit press text-fg-3 transition-colors hover:text-fg";

/** Wordmark and three links. The data providers' required attributions live on /credits (TMDB asks for a "Credits" section). */
export function SiteFooter() {
  return (
    <footer className="wrap relative mt-14 flex items-center justify-between gap-6 border-t border-line py-8 text-[13px] text-fg-3 min-[701px]:mt-16 min-[701px]:pb-12">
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
    </footer>
  );
}
