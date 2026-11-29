/**
 * The frosted-glass look shared by the stuck filter bars (`STUCK_BAR`) and the pinned phone header (`PinnedHeader`), so the two can never
 * drift into a visible tone step. The numbers (navy 55% + blur 20px + saturate 1.8) live in ONE place: `--frost-*` in globals.css.
 * Tailwind needs whole class names in the source, so the two triggers (`data-[stuck]:` on a bar, `phone:group-data-[pinned]/h:` on the
 * header) each spell the same three declarations; they only read the variables.
 */

/** Resting state: no fill, no border, no filter. The fade (`data-fade`, set a frame after the first observation) animates from here. */
export const FROST_OFF = "border-b border-transparent bg-(color:--frost-clear)";

/** The fade between the two states, switched on by `data-fade` on the element (`observeStuck`: not for the very first observation). */
export const FROST_FADE_BAR =
  "data-[fade]:transition-[background-color,border-color,backdrop-filter] data-[fade]:duration-[180ms] data-[fade]:ease-out motion-reduce:data-[fade]:transition-none";
export const FROST_FADE_HEADER =
  "group-data-[fade]/h:transition-[background-color,border-color,backdrop-filter] group-data-[fade]/h:duration-[180ms] group-data-[fade]/h:ease-out motion-reduce:group-data-[fade]/h:transition-none";

/** Glass on a bar that is `data-stuck`. */
export const FROST_ON_BAR =
  "data-[stuck]:border-line data-[stuck]:bg-(color:--frost-bg) data-[stuck]:[backdrop-filter:var(--frost-filter)]";
/** Glass on the header's layer once the page is scrolled (`data-pinned` on the header), phones only. */
export const FROST_ON_HEADER =
  "phone:group-data-[pinned]/h:border-line phone:group-data-[pinned]/h:bg-(color:--frost-bg) phone:group-data-[pinned]/h:[backdrop-filter:var(--frost-filter)]";
