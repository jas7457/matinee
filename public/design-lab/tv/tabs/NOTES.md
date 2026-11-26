# Direction B: Movies and TV as the primary tabs, sections one level down

## The idea
The header's primary nav becomes the **mode**: "Movies  TV". Each mode owns its sections one level down, shown as large title tabs in the page's title area (like Apple Music / the App Store): Movies → *At home · In theaters*, TV → *Streaming · New seasons · Upcoming*. On a phone the primary nav moves to an iOS-style **bottom tab bar** (Movies, TV, Search, Library), so the header shrinks to the wordmark and the avatar.

## How navigation works
**Desktop (1440px).** Header: `Matinee.` · `Movies  TV` (16px semibold; the current mode is white with the coral underline, the other muted) · search · bell · avatar. Below it, the page title *is* the secondary nav: the current section is the H1 (28px), its siblings sit beside it in muted text and are links. Movies keeps its existing "Now / Coming soon" segmented switch on the right of that row (unchanged); TV has no theaters, so its third section ("Upcoming") takes that job and no switch is needed. Then the unchanged sticky pill filter bar and the poster grid. The show page has no secondary row (like the movie page); the header keeps **TV** underlined so you always know which side you're on, and the wordmark and nav behave the same.

**Phone (390px).** Bottom tab bar, fixed, blurred like the filter bar, 58px + safe area: Movies, TV, Search, Library (lucide Film / Tv / Search / Library, 1.5 stroke; the active tab is white with a short coral line on its top edge, the others muted). The header drops the nav links and the search field (Search is a tab). Section titles scale to 20px so all three TV sections fit without scrolling at 390px. The bar is also present on the show page and the footer is padded to clear it.

Where it points in the mockup: Movies → `/tv-lab/tabs/movies` (+ `/theaters`), TV → `/tv-lab/tabs` (+ `/new-seasons`, `/coming-soon`), Search → `/search`, Library → `/library` (the real routes).

## Show page vs. movie page
Same stage, same components (the shared `PosterBox`, `ScoreRow`, theme builder, `TrailerButton`, service logos; the rest copied into `_components/`). Only the data changed:
- **Meta line**: `TV-MA · 2022–2026 · 5 seasons · ~62m · Drama, Comedy` (years running, "2024–present" while it's still going, instead of year + runtime).
- **Hero status**: line 1 is still "Streaming on Hulu, Disney+"; line 2 (where the movie page has "Part 2 of the X series") says where the show is in its run: *Ended · Latest season Jun 25, 2026*, *Season 4 airing · New episode Sun, Nov 29*, *Season 3 in production*, or *Season 3 premieres Mar 4* when TMDB has a premiere date.
- **Facts**: Creator(s) instead of Director/Writer, Network instead of Studio, Status (Returning series / Ended / Canceled / In production), Episode length, Original language; budget and box office are gone. One extra full-width row, **Seasons**: "5 seasons · 46 episodes" with a single muted line of premiere months ("S1 Jun 2022 · S2 Jun 2023 …"). No season or episode pages or lists.
- **Sidebar**: Where to watch is the same; Release shows *Premiered* + *Final episode* / *Latest season* / *Next episode*; Ratings shows Metacritic only (no Letterboxd/TMDB on TV for now); Links point to RT `/tv/`, IMDb, TMDB `/tv/`.
- **Everything else is the same**: artwork hero, tilted poster with pointer tilt and poster-colored shadow, per-poster theme, Apple-TV-style score block, one filled **Watch trailer** + Want to watch / Add to list / IMDb, overview, cast (series regulars from aggregate credits), More like this (TMDB recommendations). No notifications.
- Fixtures: The Bear (ended), Severance (returning, S3 in production), Yellowjackets (airing weekly now). Scores are hard-coded (The Bear exactly as briefed); card scores are derived from TMDB's rating, and direct watch links are service home pages, i.e. placeholders for Streaming Availability links. Pages are static, `noindex`, and call no API at request time (search in the header still hits the real `/api/search`).

## Trade-offs
- **+** The most familiar model (Apple TV, Netflix, Prime): one tap switches the whole product, two levels never compete, and phones get a thumb-reach bar. The movie side barely changes: "At Home / In Theaters" just moves one level down into the title row.
- **+** Scales: a third mode (Anime, Documentaries…) is one more tab.
- **−** Movie sections cost one extra click now: they used to be in the header, now it's Movies → At home / In theaters (the wordmark and the Movies tab land on the last-used section in a real build, cookie-based).
- **−** The title-tab pattern relies on muted-vs-white to read as navigation; there's no box around the inactive ones. It is quiet but a first-time visitor might read "New seasons" as a heading, not a link (hover/focus states and `aria-current` cover accessibility).
- **−** Two levels of "now vs later" exist on the movie side (title tab + Now/Coming soon switch); TV avoids it by making "Upcoming" a section. A real build might fold movie "Coming soon" into the same pattern.
- **−** A bottom bar adds fixed chrome on phones (58px), and Search/Library as tabs means those are no longer one tap from the header (they are, but as tabs). Search should become mode-aware (or return both with a Movie/TV chip).
