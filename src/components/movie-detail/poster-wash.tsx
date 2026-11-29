const IMG = "https://image.tmdb.org/t/p";

/**
 * The page-wide wash of a movie / TV page: the poster blurred to a mood and darkened, with the poster's colour glows, dissolving into
 * the page colour as you go down (1700px tall at most: `.hero-wash` in globals.css has the same number). It sits under the hero artwork and shows through its bottom fade.
 *
 * `fixed` (a title with a backdrop): the wash is part of the hero's fixed layer (`HeroBackdrop`), so image and wash can never move
 * against each other, not even in iOS's top rubber band. A fixed layer doesn't scroll, so `.hero-wash` is moved up by the scroll
 * position instead (a scroll-driven animation, never negative: during the bounce it stays put like the image; without scroll-driven
 * animation support it is `absolute` in the article and scrolls with the page, see globals.css). Without `fixed` (no
 * backdrop: a plain gradient hero that scrolls with the page) the wash is part of the page flow and scrolls like everything else.
 */
export function PosterWash({ posterPath, fixed = false }: { posterPath: string | null; fixed?: boolean }) {
  return (
    <div
      aria-hidden
      className={
        (fixed ? "hero-wash " : "absolute inset-x-0 top-0 h-[min(1700px,100%)] ") +
        "pointer-events-none overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,rgb(0_0_0/0.6)_42%,transparent_100%)]"
      }
    >
      {posterPath && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${IMG}/w342${posterPath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-90 [filter:blur(64px)_saturate(1.5)_brightness(0.55)]" />
      )}
      <div
        className="absolute inset-0"
        style={{
          background: [
            "radial-gradient(900px 700px at 12% 14%, color-mix(in srgb, var(--dominant) 24%, transparent), transparent 70%)",
            "radial-gradient(800px 640px at 92% 36%, color-mix(in srgb, var(--accent) 15%, transparent), transparent 70%)",
            "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 55%, transparent), transparent 85%)",
          ].join(","),
        }}
      />
    </div>
  );
}
