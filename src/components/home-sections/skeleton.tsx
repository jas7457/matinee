/**
 * The carousel's placeholder, in a file without "use client" so the pages' own Suspense fallbacks (server components) can draw it too: the
 * carousel is on by default, so the bar and the list must not jump down when it streams in.
 */

/** Row geometry: the same classes draw the tiles and their skeletons, so the block never changes height when the data arrives. */
export const TILE_W = "w-[27vw] min-w-[100px] shrink-0 min-[701px]:w-[140px] min-[1180px]:w-[152px]";

/** Placeholder with the carousel's exact height while its data loads. */
export function CarouselSkeleton() {
  return (
    <div aria-hidden className="pb-1 pt-4 min-[701px]:pb-2">
      <div className="wrap flex items-center gap-2">
        <div className="skeleton h-10 w-[104px] rounded-full min-[701px]:h-9" />
        <div className="skeleton h-10 w-[84px] rounded-full min-[701px]:h-9" />
        <div className="skeleton h-10 w-[160px] rounded-full min-[701px]:h-9" />
      </div>
      <div className="wrap mt-3.5 flex gap-3 overflow-hidden pb-1 min-[701px]:gap-4">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className={TILE_W}>
            <div className="skeleton aspect-[2/3] rounded-xl" />
            <div className="skeleton mt-2 h-[13px] w-4/5 rounded" />
            <div className="skeleton mt-1 h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
