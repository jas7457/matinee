const IMG = "https://image.tmdb.org/t/p/w185";

/**
 * `?bg=wall`: a faint, heavily blurred mosaic of the list's posters behind the header and page head, fading into the navy below the
 * filter bar. Static (it scrolls away with the page, no scroll effect); the only motion is a very slow sideways drift (transform on a
 * wrapper, so the blur, which is on the child, is rasterized once). w185 posters, the ones below the first screenful load lazily.
 */
export function WallBg({ posters }: { posters: { tmdbId: number; posterPath: string }[] }) {
  if (!posters.length) return null;
  return (
    <div aria-hidden className="hbg hbg-wall">
      <div className="hbg-wall-drift">
        <div className="hbg-wall-grid">
          {posters.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.tmdbId} src={`${IMG}${p.posterPath}`} alt="" width={185} height={278} decoding="async" loading={i < 8 ? "eager" : "lazy"} fetchPriority="low" />
          ))}
        </div>
      </div>
    </div>
  );
}
