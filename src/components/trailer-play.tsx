import { Play } from "./icons";
import { TrailerButton } from "./trailer-modal";

/** `group` = the name of the hover group on the card ("card" | "rc"), so the ▶ shows when the card is hovered. */
const SHOW = {
  card: "group-hover/card:opacity-100",
  rc: "group-hover/rc:opacity-100",
} as const;

/**
 * The ▶ over a card's artwork. Mouse devices only (hover + fine pointer): it fades in on hover / keyboard focus and
 * only clicking the ▶ itself opens the trailer; the rest of the card still opens the movie page. On touch screens it
 * is display:none, so it isn't reachable at all (display: none), so taps always go to the movie page. Sits above the card's stretched link.
 */
export function TrailerPlay({ videoKey, title, group, size = "md", className = "top-1/2" }: { videoKey: string | null; title: string; group: keyof typeof SHOW; size?: "md" | "lg"; className?: string }) {
  if (!videoKey) return null;
  return (
    <TrailerButton
      videoKey={videoKey}
      title={title}
      className={`absolute left-1/2 z-10 hidden -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/55 text-white opacity-0 backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-accent hover:text-on-accent focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:grid ${SHOW[group]} ${className} ${size === "lg" ? "size-14" : "size-12"}`}
    >
      <Play className={`ml-0.5 ${size === "lg" ? "size-[22px]" : "size-5"}`} />
    </TrailerButton>
  );
}
