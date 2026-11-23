export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-8 text-xs text-dim sm:flex-row sm:items-center sm:gap-8 sm:px-6">
        <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/tmdb-logo.svg" alt="TMDB" width={154} height={20} className="h-4 w-auto" />
        </a>
        <div className="space-y-1.5 leading-relaxed">
          <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          <p>
            Streaming data provided by{" "}
            <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-cream underline decoration-line underline-offset-4 hover:decoration-amber">
              JustWatch
            </a>
            . Streaming links by{" "}
            <a href="https://www.movieofthenight.com/about/api" target="_blank" rel="noopener noreferrer" className="text-cream underline decoration-line underline-offset-4 hover:decoration-amber">
              Streaming Availability API by Movie of the Night
            </a>
            . Ratings via{" "}
            <a href="https://mdblist.com" target="_blank" rel="noopener noreferrer" className="text-cream underline decoration-line underline-offset-4 hover:decoration-amber">
              MDBList
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
