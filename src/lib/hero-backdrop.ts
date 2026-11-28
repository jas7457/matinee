/**
 * The movie / TV hero backdrop (components/movie-detail/hero-backdrop.tsx): the hero's image stays fixed to the viewport and, over
 * the first hero-height of scrolling, softens into the page's ambient background. These are the numbers of that END state:
 * `blur` = CSS blur (px), applied once to a copy of the image; `bright` = brightness of that copy; `tint` = how much of the navy /
 * shadow-tone mix is laid over it; `strength` = how visible the whole layer is once the hero is scrolled away.
 */
export const HERO_BACKDROP = { strength: 0.26, blur: 20, bright: 0.9, tint: 0.28 } as const;
