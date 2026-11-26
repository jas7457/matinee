# Direction E (wildcard): the Media Dock

Live: `/tv-lab/wildcard` (TV browse) · `/tv-lab/wildcard/movies` (movie side) · `/tv-lab/wildcard/show/136315` (The Bear), `/95396` (Severance), `/107113` (Only Murders in the Building).
Static fixtures only (TMDB JSON saved once, scores hard-coded, "today" pinned to Nov 26, 2026), `noindex`.

## The idea (3 sentences)
Choosing Movies or TV is a *mode*, not a page, so it gets its own layer: a small glass pill floating at the bottom of the screen on every page, desktop and phone. The header never changes shape: it keeps the wordmark, **the current world's own two sections** (At Home / In Theaters on the movie side, Streaming / On the Air on the TV side), a search scoped to that world ("Search TV") and the account, and says nothing about the other world. The dock folds to two icons while you read down a page and opens again when you scroll up, hover or tab to it, so it is always one tap away and almost never in the way.

## How it works
- **Desktop (1440):** header exactly as in production (72px, wordmark, two section links with the coral underline, search field, bell, avatar). Bottom-center `[ 🎞 Movies | 📺 TV ]` pill, 52px high, 224px wide, blurred midnight glass with a hairline border. The lit segment (white 15%, coral icon) slides to the active world. Folded: 100px, icons only; hover, focus or scrolling up expands it.
- **Phone (390):** the same header (the bell stays hidden as today, so the wordmark, two links, search and avatar still fit with no new control) and the same pill at the bottom, above the home indicator (`safe-area-inset-bottom`). Thumb-reachable, no second header row, no tab bar eating 83px.
- **Persistence:** the dock lives in `wildcard/layout.tsx`, so it stays mounted when you switch worlds (the highlight glides instead of reloading) and every page gets an 84px spacer under its footer so it never covers the credits. Wordmark goes to the current world's home.
- **Show page:** the dock floats over it like everywhere else; the header is the movie page's overlay header with the poster accent.
- **Separation rules:** each world owns its sections, its H1 ("At home" / "Streaming"), its search scope and its notifications (the bell is movie-only; no TV notifications). Nothing on a movie page links to a show and vice versa except the dock. Shelves, lists and ratings stay one account.

## Why this, from how others do it
- **Apple TV app / iOS 26:** the floating glass tab pill is the current Apple idiom for "where am I", and it keeps content edge to edge. We borrow the pill, not the five tabs: only two choices, so it is compact.
- **Netflix, JustWatch, IMDb:** Movies/TV are header links or a header toggle. That works while the header has room; Matinee's phone header is already full (wordmark + 2 sections + search + avatar), and two worlds each with their own sections means 2 + 2 labels in one row. Putting the mode *outside* the header removes the crowding at 390px instead of shrinking labels.
- **Letterboxd / Serializd:** two separate products with identical looks. That is the feel we want (same system, separate shelves of content), but one site and one account, so the switch must be one tap and visible on every page, including detail pages.
- **Maps layer switchers / macOS Spaces:** modes live on their own layer, not in the navigation hierarchy.

How it differs from the others: not next to the wordmark (A), not a header tab level with sub-sections or a full-width bottom bar (B: here the bar is a 224px pill with two choices and the header keeps one level), not inside the wordmark (C), not one row with both media's sections (D: the header row only has the current world's sections).

## TV show page vs movie page (what changed and why)
Same artwork-first hero, tilted 3D poster, pointer tilt, poster-colored shadow, per-poster theme (`buildMovieTheme`), score block, trailer / shelf / list buttons, hairline sections, More like this.
- **Meta line:** `TV-MA · 2022–2026 · 5 seasons · Drama, Comedy` (years running, season count instead of runtime). "2024–present" for returning series.
- **Status lines:** `Streaming on Disney+, Hulu`, then one line about what's next: `Season 6 premieres Dec 8` (accent), `Season 3 in production`, or `Latest season Jun 25, 2026`.
- **Facts:** Creator(s) (or "Based on" when TMDB has none: Slow Horses), Network, Status (Returning series / Ended / Canceled), Episodes (`46 episodes`, `About 38 min each`), Original language. Budget / box office / studio dropped.
- **Cast:** TMDB aggregate credits, with episode counts (`46 episodes`) under the character name.
- **Sidebar:** Where to watch (direct links, Stream / Buy), *Air dates* instead of Release (Premiered + Latest / Next / Final season), Metacritic, Links (RT, IMDb, TMDB, official site). No season or episode lists anywhere.
- Not shown in the mock: friends, lists-with-this-title, "Your rating" is a static replica.

## Trade-offs / risks
- A floating element covers some content. Mitigations: it folds on scroll-down, sits on a spacer under the footer, and is 52px. On phones it can hide the poster score strip at the bottom of the first screen until you scroll.
- Less discoverable than a header link for first-time visitors (it is a new pattern on desktop, familiar on phones). It is always visible at rest, labelled with words, and carries icons.
- Two worlds means each header carries different labels; a returning user must learn that "Streaming" = TV's At Home. (Could be renamed "At Home" on both if the owner prefers parallel names.)
- Keyboard: the dock is the last landmark ("Movies or TV") in the tab order; a shortcut (M / T) would be a cheap add.
- Z-order: below filter popovers, sheets and the trailer overlay (z 55+), above the sticky filter bar (z 40).

## Files
`src/app/tv-lab/wildcard/`: `layout.tsx` (dock), `page.tsx` (TV browse), `movies/page.tsx`, `show/[id]/page.tsx`, `_components/{media-dock,header,browse,poster-card,show-detail,icons}.tsx`, `_data/{index.ts,shows.json,movies.json,fetch-fixtures.ts}`. Shared components are imported read-only (PosterBox, ScoreRow, TrailerButton, PosterScores, Poster, ServiceLogo, Wordmark, SiteFooter, buildMovieTheme).
