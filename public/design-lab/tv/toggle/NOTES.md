# TV navigation: Direction A, "Movies | TV" segmented switch in the header

**Live:** `/tv-lab/toggle` (TV browse) · `/tv-lab/toggle/movies` (movie side) · `/tv-lab/toggle/show/136315` (The Bear), `/95396` (Severance), `/107113` (Only Murders in the Building). All `noindex`, all static (saved TMDB JSON, hard-coded scores; no API call at request time).

## The idea
A compact two-option switch, **Movies | TV**, sits right next to the "Matinee." wordmark and flips the whole site between the two worlds. It is built like the site's existing Now / Coming soon control (same inset pill, same `s3` active chip), so it reads as "part of the system", not a new widget. The section links beside it belong to the current world, so the header always says where you are twice: which world (the switch) and which page of it (the underlined link).

## How the nav works
- **Desktop (1440):** `Matinee.` · `[Movies | TV]` · section links · search · bell · avatar. Movies: *At Home · In Theaters* (unchanged). TV: *Streaming · New Seasons · Coming Soon* (Streaming = what you can watch tonight; New Seasons = returning shows with a season out now or premiering soon; Coming Soon = announced premieres). The switch is two real links (`aria-current="page"`), so it works without JS, is prefetchable and shareable.
- **Phone (390):** the header keeps wordmark, switch, search, avatar (the bell lives in the avatar menu there, as today); it fits with room to spare, so the switch is never hidden. The section links leave the header and **become the page title**: a row of 17px semibold labels (current one bright with the coral underline) replaces the H1. The Movies "At home" page keeps the Now / Coming soon pill under it.
- **On a show page** the header floats over the hero (frosted switch, poster-colored accent) with TV active. On phone it shows only the switch (no section row: a title page has no title area for it); tapping TV returns to Streaming.
- Not built (would be in the real thing): remember the last mode in a cookie so the wordmark / `/` opens where you left off; search results grouped by Movies / TV.

## Show page vs. movie page
Same components and layout (tilted 3D poster with pointer tilt and poster-colored shadow, per-poster `buildMovieTheme` palette, Apple-TV score block, Watch trailer / Want to watch / Add to list, Where to watch with direct links, overview, facts grid, cast, More like this). Reused read-only: `PosterBox`, `ScoreRow`, `WhereToWatch`, `SectionTitle`, `TrailerButton`; the rest is a copy in `_components/show-detail.tsx`. What changed, and why:
- **Meta line:** `TV-MA` box · **years running** (2022–2026 / 2021–present) · **"5 seasons · 46 episodes"** (the one-line seasons summary) · genres. Runtime moves to the facts (a single number is meaningless for a show).
- **Two status lines** under it: where it streams (as on movies), then where the series stands: *Ended · Latest season Jun 25, 2026*, *Returning series · Season 6 premieres Dec 8*, *Returning series · Season 3 in production*. This replaces the movie page's "In theaters / Coming <date>" logic.
- **Facts:** Creator (not Director), Network, Type, Episode length (~35 min), Original language, Studio. Budget / box office dropped.
- **Sidebar:** "Release" becomes **Air dates** (Premiered · latest season · next season, or "in production, no date yet"); Ratings show Metacritic + TMDB (no Letterboxd for shows); Links go to the TMDB `/tv` page.
- **Cast** shows the character and episode count ("46 eps"). **More like this** is TMDB recommendations as plain posters (no score strip: we have no show-level scores for them in the mock).
- No season or episode pages or lists. No notifications. The shelf / rating controls are static look-alikes (no accounts in the lab).

## Trade-offs
- (+) Zero-learning, one control, and the Movies world stays exactly as it is today (header links unchanged). The switch costs ~140px of header and gives a permanent, thumb-reachable "you are in TV" signal on phones.
- (+) Both worlds can have their own sections without crowding: the header only ever shows one set.
- (−) Two levels of navigation in one header (switch + links) is more chrome than a single list; on phone the section labels have to move out of the header.
- (−) Cross-world discovery is one tap away but not visible (a TV link doesn't show while you browse movies), and a segmented control suggests two equal peers, which is a promise TV has to keep content-wise.
- (−) On a title page the section links are hidden on phone, so going from a show to "New Seasons" is two taps (TV, then the label).

## Data notes
Fixtures: `src/app/tv-lab/toggle/_data/show-{136315,95396,107113}.json` (trimmed TMDB `/tv/{id}` with aggregate credits, videos, content ratings, recommendations, US watch providers; saved by `_data/fetch-fixtures.ts`), plus `browse-tv.json` / `browse-movies.json` for the grids. Scores are hard-coded (The Bear: Tomatometer 93% (470), Popcornmeter 79% (10K+), IMDb 8.5 (330K), Metacritic 83); the other posters in the grids get deterministic made-up scores. Direct watch links are real only where TMDB's `homepage` gave one (Severance → Apple TV, Only Murders → Hulu); the rest fall back to TMDB's watch page, as the movie page does. "Today" is fixed at 2026-11-26. TMDB currently marks The Bear **Ended** after season 5 (Jun 25, 2026).
