/** Endless scroll loads this many pages by itself; after that a "Load more" button takes over, so the footer can be reached. */
export const AUTO_PAGES = 3;

/** Should the next page load by scrolling (true) or wait for a click (false)? `autoLoaded` = pages the scroll has already fetched. */
export const loadsOnScroll = (autoLoaded: number) => autoLoaded < AUTO_PAGES;
