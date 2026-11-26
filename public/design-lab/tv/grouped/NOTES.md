# D · Grouped: one nav row, sections grouped by medium

**Idea.** There is no "mode". The header carries one nav row with both media always visible and named by a tiny caps label: `MOVIES  At Home · In Theaters │ TV  Streaming · New Seasons`. Movies and TV are separate worlds (different pages, filters, cards), but they are one click apart from anywhere, and the current page is the only thing that is underlined. Nothing about the nav changes between the movie side and the TV side except which link is lit.

Live (after deploy), all `noindex`, static fixtures, no API calls at request time:
- TV browse + nav: `/tv-lab/grouped` (also `/new-seasons`)
- Movie side + nav: `/tv-lab/grouped/movies` (also `/movies/theaters`)
- Show pages: `/tv-lab/grouped/show/136315` (The Bear), `/95396` (Severance), `/95480` (Slow Horses)

## How the nav works

**Desktop (≥1100px).** Inline in the 72px header, between the wordmark and search/bell/avatar. Each group is a 11px tracked-caps label (Geist 600, `fg-3`; the group you are in is one step brighter, `fg-2`) followed by its links in the existing 15px nav style. A 1px hairline divider separates the groups. Active link = white text + 2px accent underline (exactly today's nav). On a show page (not a nav item, like movie pages today) the TV label is lit and no link is underlined. At 1440 it uses ~700 of 1376px, so there is room for the search field.

**Phone and small tablet (<1100px).** The inline row would push the avatar off screen, so the nav becomes a **second row under the header**, same links, but each label sits *above* its links (label / links, two lines, ~46px tall). That stacked layout is what makes both groups fit at 390px with no scrolling (≈335px of 358). The row is plain text with the same accent underline, deliberately *not* pills, so it can't be confused with the pill filter bar directly below it on the browse pages. If the viewport is narrower than ~340px the row scrolls sideways (`no-scrollbar`). Header gets: wordmark, search icon, avatar (bell is already hidden on phones today). On the show page the row floats over the artwork with a soft text shadow.

## Show page vs. movie page

Layout, theming, 3D tilted poster + pointer tilt + poster-colored shadow, per-poster palette (`buildMovieTheme`, palettes computed by the real `fetchPosterPalette`), score row, trailer overlay, sidebar, facts grid, cast rail and "More like this" are the movie page's own code (imported read-only: `PosterBox`, `ScoreRow`, `TrailerButton`, `WhereToWatch`, `Section`, theme) or copies of it. The only differences, and why:

| Movie page | Show page | Why |
|---|---|---|
| MPA rating · year · runtime · genres | TV-MA · **2022–2026 / 2022–present** · **N seasons** · genres | TV is a run of years and seasons; one episode's runtime isn't the headline |
| Status line "Streaming on X" | same, plus **a second line**: "Season 7 premieres Mar 4, 2027" (accent), "Season 3 in production", "Latest season Jun 25, 2026" or "Final season …" (ended) | The first question on a show is "is there more coming?". Computed from `next_episode_to_air`, undated seasons, or the last season's air date |
| Facts: Director, Writer, Studio, Language, Budget, Box office | **Creator(s)**, **Network**, **Status** (Returning series / Ended / Canceled / In production), **Seasons** (+ episode count), **Episode length**, Language | The TV equivalents; budget/box office don't exist. Facts that are missing (Slow Horses has no `created_by` in TMDB) drop out and the grid re-balances, same as the movie page |
| Release (theatrical, home) | **Run**: First aired, Latest season, "6 seasons, 36 episodes" | The one-line seasons summary; no season or episode lists |
| Ratings: Metacritic, Letterboxd, TMDB | Metacritic, TMDB | Letterboxd has no show-level score |
| Cast shows character | character · **episode count** (aggregate credits) | Natural for TV and free in the data |
| More like this = movies we list | TMDB recommendations (TV) | Same rail, TV cards |
| Where to watch / In theaters line | Where to watch only | No theatrical window; rows are subscription / free / rent-buy, same component |

Not included by design: season or episode pages, notifications (the bell stays in the header because it's global, but the show page has no "notify me" affordance). "Want to watch" and "Add to list" are static look-alikes in the lab (no sign-in flow); **Watch trailer** is the one filled button and really plays the trailer.

## Data

`_data/fixtures/*.json` is TMDB `/tv/{id}` saved once with `_data/fetch-fixtures.ts` (`tsx --env-file=.env.local`): The Bear 136315, Severance 95396, Slow Horses 95480 (returning, Apple TV) + 14 trending movie posters. Hard-coded **mock** values, flagged here so nobody mistakes them for data: show-level scores (The Bear is the brief's 93% / 79% / 8.5 / 83; the others plausible), direct streaming links (Streaming Availability would supply these; Prime Video rows deliberately fall back to TMDB's watch page to show both cases), typical episode runtime (TMDB's `episode_run_time` is empty on all three), the Slow Horses "Season 7 premieres Mar 4, 2027" date (TMDB has none yet), and the card scores on the browse pages and "More like this" (spread deterministically from TMDB's vote average). "Today" is pinned to the fixture date (`AS_OF`) because static pages can't read the clock under cacheComponents; production would use `todayUS()`. TMDB's own data says The Bear is *Ended* after season 5 (Jun 2026) and Severance is *Returning* with season 3 undated, so those are what the pages show.

## Does it stay clean? An honest verdict

**Yes today, with limits.** Four links in one row is calm: nothing to learn, no mode to forget, the user always sees the whole site. Labels + one hairline are enough grouping; the page reads as two small sections, not as a tab bar. The phone version is the pleasant surprise: the stacked label/links row fits 390px without scrolling and shows both media at once.

**Trade-offs and where it breaks:**
1. **It doesn't scale.** Each new top-level page costs ~90px. Six links is the ceiling on desktop at 1100px; adding "Coming soon" or "Lists" as siblings would force the two-row layout on laptops too. The design is right for 2 + 2, borderline for 3 + 3.
2. **Header gets busier than today's** (4 links + 2 caps labels + divider vs. 2 links). Fine at 1440, noticeably denser at 1100–1280 where the search field is the next thing to squeeze (we switch to the second row below 1100).
3. **Phone loses ~46px of vertical space** to the nav row on every page, and it is not sticky (it scrolls away with the header, like today's header). The existing sticky filter bar would be next to it only on browse pages, so the two rows of "chips" are told apart purely by style (text + underline vs. pills).
4. **No visual "you are in TV now" signal beyond the lit label and underline.** A show page doesn't re-theme the chrome. That's intentional (owner wants the separation in content, not in chrome), but a user deep in TV sees the same header as in movies; the separation is carried by the page, not by the navigation.
5. **Labels are tiny (11px caps, `fg-3`).** They are decorative-plus-semantic (group names), legible but easy to ignore; the divider does most of the grouping work. On the overlay header over bright artwork they get a shadow on phone only.
6. Search stays shared (it already returns movies and people); TV results would need a medium chip, not covered here.

**Recommendation.** Strong choice if the site stays at two media with two views each; the simplest mental model of the five directions (no state). If more sections are expected, prefer a direction with a switch or a menu.
