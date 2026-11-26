# TV · Direction C: the mode lives in the brand

**Idea.** The wordmark becomes the switch between two worlds: "Matinee. [Movies ▾]" and "Matinee. [TV ▾]". The pill is always on screen (so a first-time visitor sees there are two modes without hunting), the rest of the header stays exactly as calm as today, and each mode gets its own accent: Movies keep coral `#ff4d7d`; TV takes the palette's own secondary, the mint `--accent-2` `#3fe0c5`. Nothing new enters the Midnight palette.

Live (mockup, `noindex`, static TMDB fixtures, no API at request time):
- TV browse: `/tv-lab/brand` · Movies side: `/tv-lab/brand/movies`
- Show pages: `/tv-lab/brand/show/136315` (The Bear, ended) · `/95396` (Severance, returning, season 3 announced without a date) · `/114461` (Ahsoka, returning, "Season 2 premieres Jan 20, 2027")

Screenshots in this folder: `nav-desktop-movies` (first visit, with the tip), `nav-desktop-tv`, `nav-desktop-menu` / `nav-desktop-menu-tv` (switcher open), `nav-phone` (first visit · switcher sheet · TV), `browse-desktop`, `show-desktop` (+ `-severance`, `-ahsoka`), `show-phone`.

## How the navigation works

**Desktop (1440).** `Matinee.` (goes home to the current mode) · the pill (`Movies ▾` / `TV ▾`, 34px, `white/8%`) · the section links (Movies: At Home, In Theaters; TV: Streaming, Coming soon) · search, bell, avatar on the right. The pill opens a 340px popover: two rows, each with a tile showing the wordmark's "M." in *that* mode's dot color (coral / mint), a name, a one-line blurb and a check on the current one. A footnote says lists, filters and scores are separate and the account is shared. Esc or an outside click closes it; focus lands on the current row. Choosing a row goes to that mode's home.

**Phone (390).** Row 1 is brand + pill + search + bell + avatar and fits without squeezing. The two section links drop to a quiet second row with a hairline (list pages only: on a detail page the hero artwork gets the room, and the pill is still there). The switcher is a bottom sheet like the site's filter sheets (same radius, handle, scrim).

**Accent per mode.** One `:root` override per TV page (`ModeTheme`): `--accent`, `--accent-hi`, `--on-accent` and the two top glows swapped (mint on the left, a trace of coral on the right). So the wordmark dot, the active underline, selection, focus ring and the one filled button follow the mode with no component changes. The wordmark dot always keeps the *mode* color, including on show pages where the rest of the page takes the poster's palette (a deliberate difference from movie pages, where the header takes the poster accent): the dot is the mode's identity.

**How a first-time visitor finds TV.** (1) The pill is permanent and names the current world. (2) On the Movies side, until they have opened it once, the pill carries a small mint "New" dot and, after 0.6s, a one-time tip under it: "TV shows are here. Movies and TV live side by side now. Switch any time from the wordmark." with `Browse TV` / `Got it`. Opening the menu, either button, or reaching the TV side retires both (a `localStorage` flag here; a real build should set a cookie so the server can skip rendering the tip). (3) Inside the open menu the TV row also says "New" until seen. Nothing else on the Movies page changes.

## Show page vs movie page

Same structure and the same components (the tilted 3D poster with pointer tilt and poster-colored shadow, per-poster palette via `buildMovieTheme`, score block, Watch trailer / Want to watch / Add to list / IMDb, Where to watch with direct links, overview, facts, cast, More like this). Imported read-only from the movie page, not edited. Differences, all because TV data is different:
- **Meta line**: `TV-MA · 2022–2026 · 5 seasons · ~62 min · Drama, Comedy` (years running, "2024–present" while returning, seasons, typical episode length).
- **Status block** (replaces the movie's one-line status): line 1 where it streams; line 2 where the show stands: `Ended · Latest season Jun 25, 2026`, `Returning series · Season 2 premieres Jan 20, 2027`, `Returning series · Season 3 announced · date TBA`. "Returns" instead of "premieres" when the next episode is mid-season.
- **Facts** (6 cells, same grid): Created by, Network, Seasons ("5 seasons / 46 episodes"; this is the one-line seasons summary, no season or episode pages), Episode length, Content rating, Original language. (Movie: director, writer, studio, language, budget, box office.)
- **Sidebar**: Where to watch · **Airing** (replaces Release: first aired + latest/next season date) · Ratings (Metacritic, TMDB; no Letterboxd for TV) · Links.
- No "Your rating / review" block, no notifications, no series/collection row, no theaters.

## Data (all static)
`_data/shows.json`, `browse.json`, `movies.json` come from TMDB (`/tv/{id}` with aggregate_credits, videos, recommendations, content_ratings, watch/providers US, external_ids) via `_data/fetch-fixtures.mts` (`pnpm tsx --env-file=.env.local src/app/tv-lab/brand/_data/fetch-fixtures.mts`). Palettes are computed with the app's own `posterPalette`. Scores are hard-coded (The Bear as briefed; the rest invented but plausible; "More like this" scores are derived from TMDB's vote average and are placeholders). The "direct" watch links are search deep links, placeholders for the Streaming Availability links. "Today" is pinned to 2026-11-26 so dates read the same on every visit.

## Trade-offs
- **Pro:** zero new chrome. One pill, one extra word in the header. The site's primary nav doesn't change for movie-only users, and a mode switch tied to the logo is a familiar pattern (a brand family: "Matinee. TV"). The accent shift gives a free, always-visible "where am I" cue, and the palette stays Midnight.
- **Con: discoverability is a bet on the pill + one-time tip.** A menu hides the other mode; a visitor who dismisses the tip and never taps the pill may never find TV. A persistent tab pair (other directions) wins on pure discoverability. Mitigations I'd add in a real build: remember the last mode and open `/` in it; search that returns both ("Movies" and "TV shows" groups, jumping modes); TV cards in "More like this" never cross modes.
- **Con: phones lose one tap.** The section links move to a second row (or into the sheet), a switch is two taps (pill, row). Switching is rare, so this seemed the right place to spend taps.
- **Con: bell and search are shared.** I kept the bell (account level, movies' notifications today) and made the search placeholder mode-scoped ("Search movies" / "Search TV"); the real search would need a TV type-ahead.
- **Con: the mint accent on the TV side is a second brand color,** but it is already `--accent-2` in the system and was only used for "new" badges. Colorblind check: the mode is never carried by color alone (the pill says "TV").
- Poster-themed show pages override `--accent` inside the article (as movie pages do), so there the mint shows only in the wordmark dot; that is why the dot is the identity carrier.
