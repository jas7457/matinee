import Link from "next/link";
import { Wordmark } from "./wordmark";

const link = "text-fg-2 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg hover:decoration-accent";

export function SiteFooter() {
  return (
    <footer className="wrap mt-14 border-t border-line py-8 text-[13px] leading-relaxed text-fg-3 min-[701px]:mt-16 min-[701px]:pb-12">
      <div className="flex flex-col items-start gap-3.5 min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-7">
        <Wordmark className="text-[26px] text-fg-2" dot="size-1.5" />
        <div className="flex max-w-[900px] flex-col gap-2.5 min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-[18px]">
          <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/tmdb-logo.svg" alt="TMDB" width={154} height={20} className="h-3 w-auto" />
          </a>
          <div className="space-y-1.5">
            <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
            <p>
              Streaming data provided by{" "}
              <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className={link}>
                JustWatch
              </a>
              . Streaming links by{" "}
              <a href="https://www.movieofthenight.com/about/api" target="_blank" rel="noopener noreferrer" className={link}>
                Streaming Availability API by Movie of the Night
              </a>
              . Ratings via{" "}
              <a href="https://mdblist.com" target="_blank" rel="noopener noreferrer" className={link}>
                MDBList
              </a>
              .
            </p>
            <p>
              <Link href="/privacy" className={link}>
                Privacy
              </Link>
              {" · "}
              <Link href="/terms" className={link}>
                Terms
              </Link>
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
