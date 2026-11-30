import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { TMDB_NOTICE } from "@/lib/site";

export const metadata: Metadata = { title: "Credits · Matinee" };

const link = "text-fg underline decoration-line-3 underline-offset-[3px] transition-colors hover:decoration-accent";

/**
 * The data providers' attributions, in the wording their terms ask for:
 * - TMDB (API Terms of Use §3 and the logos page): a current approved logo, less prominent than ours, plus the exact notice (TMDB_NOTICE), in an "About"/"Credits" section; link to themoviedb.org.
 * - JustWatch: TMDB's watch-provider data must be attributed to JustWatch.
 * - Streaming Availability API (pricing FAQ / terms): "… provided by Streaming Availability API by Movie of the Night", linked to its API page.
 * - MDBList: not required; credited anyway.
 * - OMDb: its data is CC BY-NC 4.0 (omdbapi.com footer): attribution + non-commercial (Matinee is a free hobby site); credited with the licence.
 */
export default function CreditsPage() {
  return (
    <LegalPage title="Credits">
      <p>Matinee is built on data from these services. Thank you to all of them.</p>
      <section>
        <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" className="mb-3 inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/tmdb-logo.svg" alt="TMDB" width={65} height={28} className="h-7 w-auto" />
        </a>
        <h2>The Movie Database (TMDB)</h2>
        <p>
          Movie and people details, posters, artwork, trailers and release dates come from{" "}
          <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" className={link}>
            TMDB
          </a>
          .
        </p>
        <p className="mt-2">{TMDB_NOTICE}</p>
      </section>
      <section>
        <h2>JustWatch</h2>
        <p>
          Streaming data provided by{" "}
          <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className={link}>
            JustWatch
          </a>
          : where-to-watch data (which services have a movie or show in your country: the United States or Canada), shown on posters and title pages.
        </p>
      </section>
      <section>
        <h2>Streaming Availability API</h2>
        <p>
          Streaming availability information is provided by{" "}
          <a href="https://www.movieofthenight.com/about/api" target="_blank" rel="noopener noreferrer" className={link}>
            Streaming Availability API by Movie of the Night
          </a>
          .
        </p>
      </section>
      <section>
        <h2>MDBList</h2>
        <p>
          Rotten Tomatoes and IMDb scores are gathered through{" "}
          <a href="https://mdblist.com" target="_blank" rel="noopener noreferrer" className={link}>
            MDBList
          </a>
          .
        </p>
      </section>
      <section>
        <h2>OMDb API</h2>
        <p>
          IMDb ratings of TV episodes come from the{" "}
          <a href="https://www.omdbapi.com" target="_blank" rel="noopener noreferrer" className={link}>
            OMDb API
          </a>
          , whose data is licensed{" "}
          <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer" className={link}>
            CC BY-NC 4.0
          </a>
          . Season averages are calculated by Matinee.
        </p>
      </section>
    </LegalPage>
  );
}
