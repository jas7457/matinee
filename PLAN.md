# Matinee: Plan

A personal site for me and friends: **new movies you can watch at home tonight**, with real ratings.
It has a "Home" page (movies you can watch at home) and an "In Theaters" page.

## Goals (Home page)

- Only movies available **right now** in the US: streaming, free, rent or buy. Nothing upcoming, nothing only in theaters.
- Only **new** movies: released in the US on or after **Jan 1, 2025** (was 2026; widened Nov 2026). A 2011 movie that was just added to Netflix never shows up.
- **Sort by**: Newest (home release date, the default), Theatrical date, Tomatometer, Popcornmeter, IMDb rating, Title A–Z. Endless scroll for the first 3 pages, then a "Load more" button (so the footer credits are reachable).
- Shows both **US theatrical date** and **home release date**.
- Filters: **services** (Netflix, Max, …), **how you watch** (subscription / free / rent / buy), **genres**, **min Tomatometer**, **min Popcornmeter**, **min IMDb**.
- Scores on each movie: RT critics, RT audience, IMDb, plus Metacritic / Letterboxd where available, **each with its review/vote count** (e.g. "100% · 3 reviews").
- **Minimum review counts** you set yourself, right on the main page (see "Review-count thresholds").
- **Accounts (optional)**: sign in with Google or Apple to keep **shelves** (Want to watch / Watching / Watched) with star ratings and reviews, an in-app notification when a movie you want to watch starts streaming, and keep your services / language / minimums as your defaults (see "Accounts, shelves, ratings, reviews & notifications"). Everything still works signed out.

## How it works

```
 Daily job (GitHub Actions)                 Website (Next.js on Vercel)
 ─────────────────────────                  ───────────────────────────
 TMDB  → new US movies, release dates,  ┐
         where to watch                 ├─► Postgres (Neon) ◄── pages read only from here
 MDBList → RT / IMDb / Metacritic /     ┘
           Letterboxd scores
```

- Only the daily job calls the outside APIs, so site traffic never uses up API limits.
- The site reads from our own database, so any mix of filters and sorting is fast.
- Tradeoff: "available tonight" can be up to ~1 day out of date.

## Data sources

| Source | Used for | Free limit | Notes |
|---|---|---|---|
| **TMDB** | Movie list, posters, US release dates by type, where to watch (from JustWatch), IMDb ID | High (about 50 requests/sec) | Non-commercial; must credit TMDB and JustWatch |
| **MDBList** | RT critic + audience, IMDb, Metacritic, Letterboxd, **with counts**; also a digital release date | 1,000/day | Has a batch lookup (many movies per request), which may stretch the limit further. Paid tier €1/mo = 10k/day if ever needed |
| **Streaming Availability API** (Movie of the Night, v4) | Direct links to a movie's page on each service (Netflix, Prime, Hulu, Disney+, HBO Max, Apple TV, Peacock, Paramount+, Tubi, …), so the service logos are clickable | **1,000 calls per month** (hard limit) | 1 call per movie (free when the API doesn't know it), or 20 movies per call when paging the catalogs. Quota is read from the `x-quota-*` response headers. Must credit "Streaming Availability API by Movie of the Night" (footer). Covers fewer services than TMDB (no Fandango, Google Play, YouTube, Plex…); those logos link to TMDB's JustWatch page instead |
| **OMDb** (optional backup) | IMDb, RT critic, Metacritic | 1,000/day | Fills gaps if MDBList is missing a score |

## Streaming services

All from TMDB (data from JustWatch); no extra API needed. TMDB's list of US services is fetched live, so new services show up on their own.

- **Must-haves (confirmed in TMDB):** Netflix, Prime Video, Apple TV (the subscription; formerly Apple TV+), Disney+, HBO Max, Hulu
- **Also available:** Paramount+, Peacock, Starz, MGM+, AMC+, Shudder, Criterion Channel, MUBI, …
- **Free:** Tubi, Pluto TV, The Roku Channel, Plex, Kanopy, Hoopla, …
- **Rent / buy:** Apple TV store, Amazon, Fandango at Home (Vudu), Google Play, YouTube, …

**Cleanup needed:** TMDB has several entries for one service (e.g. "Netflix" and "Netflix Standard with Ads", or "HBO Max Amazon Channel" for HBO Max inside Prime Video). We merge these into one clean filter entry per service, and show the main services first.

## Release dates

From TMDB's US release dates:
- **Theatrical date**: earliest US *theatrical* or *limited* release.
- **Home release date**: the earliest of:
  1. TMDB US *digital* date
  2. TMDB US *physical* date
  3. **The first day our job saw it on any US service.** We record this ourselves. It's the most accurate, but only from the day the job starts running.

TMDB's digital dates are entered by users and sometimes missing, which is why (3) is there.
Festival premieres are ignored because we only use US dates.

## Which movies get in (the junk filter, adjustable)

A movie is listed when **all** of these are true:
- Its first US release (theatrical, digital or physical) is on or after the cutoff in `src/sync/config.ts` (2025-01-01).
- It's available on at least one US service today.
- It isn't marked adult, and its runtime is ≥ 60 min.
- It has at least a minimum number of votes (start: TMDB ≥ 10 votes **or** IMDb ≥ 500 votes; adjust once we see the list).

## Database (first version)

- **genres**: TMDB genre id, name (Action, Comedy, Horror, …)
- **movie_genres**: movie, genre (a movie can have several)
- **movies**: TMDB id, IMDb id, title, year, poster, runtime, `us_theatrical_date`, `us_digital_date`, `us_physical_date`, `first_seen_available`, `home_release_date` (computed), `is_available`, `in_theaters` / `in_theaters_since` / `in_theaters_checked_at` (see the daily job, step 7), `upcoming_theatrical_date` / `upcoming_home_date` / `upcoming_home_service` / `upcoming_checked_at` (Coming soon, see step 8), timestamps
- **providers**: service id, name, logo
- **availability**: movie, service, type (subscription / free / ads / rent / buy), last seen
- **watch_links**: movie, our service key, type (flatrate / free / rent / buy), direct link, video link, fetched_at (movies also have `links_fetched_at` / `links_next_refresh_at`)
- **ratings**: movie, each score **with its count**: RT critic + number of critic reviews, RT audience + number of audience ratings, IMDb + votes, Metacritic + critic count, Letterboxd + votes, TMDB + votes; `fetched_at`

## The daily job

1. **Find candidates.** Ask TMDB's search ("discover") for US movies released since 2026-01-01 that are available on a US service. This takes a handful of calls.
2. **Get details per movie** (1 TMDB call each): release dates, where to watch, IMDb id. Save them, set `first_seen_available` if new, and mark movies that left every service as unavailable (hidden).
3. **Get scores** from MDBList for movies that have none yet or are due for a refresh:
   - home release < 30 days ago → every 2 days (RT moves a lot early on)
   - < 90 days → weekly
   - older → monthly
   - **upcoming** ("Coming soon" movies, an announced theatrical or home date still ahead) → every 3 days (`upcoming.ratingsEveryDays`); in theaters stays at 2
4. Stays well under 1,000 MDBList calls/day. The first fill (likely a few hundred to ~1,500 movies for 2026) may take 1–2 days, newest first. It can also be run once from a laptop.

5. **Want-to-watch** (`src/sync/watchlist.ts`, inside every `runSync` call): re-check titles on people's Want to watch shelf that aren't streaming yet and create the `now_streaming` notifications (see "Accounts, shelves, ratings, reviews & notifications").

6. **Direct watch links** (`src/sync/links.ts`, a step at the end of the sync; also `pnpm sync:links`). Spends a *daily allowance* of the monthly quota (1,000 calls; a 404 "not in the API" costs nothing, a catalog page costs 1). Allowance = `floor((granted − used − 50 reserve) / days until reset)`, capped at 150/day; **while a backlog exists it is front-loaded** (everything except `steadyPerDay` = 10 calls for each remaining day may be spent today, still capped at 150), so a backlog is cleared in days. Stops on HTTP 429. Only movies whose **first US release is on or after `releaseCutoff`** (2025-01-01) are ever looked up; older movies (the 2000+ backfill) keep TMDB's watch page as the link, which also keeps the queries small however big `movies` grows.
   - **Why coverage stalled (Nov 2026):** the old weekly "bulk pass" paged each subscription catalog separately for `year_min` = the cutoff of that moment (2026), ordered by release date, and was at most 60% of a day's allowance; when the cutoff widened to 2025 the ~1,200 listed 2025 movies were never reached, and a manual 400-call backfill on Nov 23 spent the month's calls on 2026 titles and the day's allowance, leaving the bulk state "stuck" at 0 pages (it simply had no budget). Refreshes every 30 days would have eaten the rest.
   - **1. Catalog sweep, only while there is a backlog** (≥ `sweepMinBacklog` = 30 listed movies without links within one first-release year; `links_sweep` in `sync_state`): one query over **all catalogs at once** (`catalogs=netflix,prime,hulu,disney,hbo,apple,peacock,paramount,starz,amc,mubi,criterion,tubi,plutotv,roku`, no type suffix so rent/buy come along), `year_min = year_max = <year with the biggest backlog>`, ordered by **release date, newest first** (popularity order finds the most per page at first, but its cursor was lost when a sweep ended early and the next one re-read the already covered top; the newest months are also what the lookups cover first), 20 movies per call. Each response lists every US service of the movie, so one page fills Netflix, Prime, Tubi, rent/buy links… for every movie of ours on it (listed or not). A year's sweep ends when `hasMore` is false, after 150 pages, or when **12 pages in a row found nothing** (the top of the list is already covered) or, once it has found something, the **last 3 pages found fewer than 1.5 new listed movies per page on average** (a page costs 1 call and a lookup 1 call per movie, so break-even is 1). First prod run (Nov 24, popularity order): 62 pages found 695 listed movies (11 per page) before the yield fell below the break-even; the long tail of obscure titles yields ~1 per page, so the rest goes through per-movie lookups; it isn't repeated for 60 days, and then **continues at the cursor where it stopped** (`resume`). The sweep takes at most 70% of a run's calls.
   - **2. Per-movie lookups** (1 call, 404 free), in this order: (a) listed movies with **no links yet**, newest home-release *month* first, most popular (TMDB popularity) first within a month; (b) **service gaps**: movies released in the last 180 days where TMDB (JustWatch) lists a service we cover but we hold no link for it (a movie gained a service), re-checked at most every 30 days; (c) with what's left, a **refresh** of links older than 90 days (links rarely change). A lookup that finds nothing is re-tried after 21 days (the API may learn the movie later).
   - Their service ids and add-on channels ("HBO Max" inside Prime) are mapped onto our service keys in `src/lib/watch-links.ts`. In the UI each logo links to the matching offer type's link, else any link for that service, else TMDB's watch page.
   - The old weekly bulk pass (`links_bulk`) is gone. Not done: prioritising in-theaters movies about to go home (their links are fetched once they're listed, newest first, which is within a day).

7. **In theaters** (`src/sync/theaters.ts`, a step of every `runSync` call, before the watchlist step; also `pnpm sync:theaters`, which runs just this step plus ratings for in-theater movies). Resumable (state in `sync_state` key `theaters`), re-collects at most every 12 h:
   - **Candidates:** TMDB `/movie/now_playing?region=US` (up to `theaters.maxPages` pages) plus `/discover/movie` with `region=US&with_release_type=2|3&release_date.gte=<today−60d>&release_date.lte=<today>` (sorted by popularity), which catches wide and limited releases now_playing misses.
   - Each candidate goes through `syncMovie` (dates, palette, trailer, availability; skipped if the main sync refreshed it < 12 h ago), then the flag is set right away.
   - **A movie is `in_theaters`** when it appeared in this run's lists, isn't adult, has runtime ≥ 60 (or unknown), has a US theatrical date no later than today and at most 75 days ago (30 days for movies only discover found: they may have left already), and passes the light junk filter (TMDB votes ≥ 10 **or** popularity ≥ 10; all knobs in `SYNC_CONFIG.theaters`). `in_theaters_since` = the day we first flagged it. When the queue is done, the flag is cleared on every movie that dropped out of the lists. The flag is independent of `is_listed`: a movie can be in theaters and at home.
   - **Ratings:** in-theater movies are always "due for ratings" (even when not streaming), come first in the MDBList queue, and refresh every 2 days (`theaters.ratingsEveryDays`) because RT scores move fast in release weeks. Still batched 100 per call.
   - **Want to watch:** theater movies are ordinary `movies` rows, so `src/sync/watchlist.ts` handles them: when one goes to digital/streaming (the theaters step re-syncs it daily), the "now streaming" notification is created.

8. **Coming soon** (`src/sync/upcoming.ts` + the pure rules in `src/sync/upcoming-logic.ts`, a step of every `runSync` call after the theaters step; also `pnpm sync:upcoming [--force]`). TMDB only for the dates (**no Streaming Availability calls**; scores come from the normal MDBList ratings queue, see "Ratings" below). Resumable (state in `sync_state` key `upcoming`), re-collects at most every 12 h:
   - **Candidates:** `/discover/movie?region=US` for US theatrical / limited dates (`with_release_type=2|3`, tomorrow → +365 days) and for US digital dates (`with_release_type=4`, tomorrow → +180 days), most popular first; a list stops once a page's best movie is under popularity 1.5 or after `upcoming.maxPages` (8) pages. Plus every movie we already show as upcoming (so a date TMDB moved or removed is noticed). TMDB's date filter matches ANY of a movie's US dates, so candidates are verified against their own release dates.
   - Each candidate goes through `syncMovie` (skipped when details are < 6 h old), which now also stores the upcoming fields from the movie's US `release_dates` (so on-demand movie pages, the watchlist and the main sync keep them current too), plus the usual poster palette, genres and **trailer key** (so the ▶ works on every upcoming card). When the queue is done, dates that have arrived are cleared (`clearPassed`); every query also ignores dates ≤ today, so a missed clean-up never shows a stale movie.
   - **Rules (never guess a date):** only dates TMDB lists for the US. *Theatrical:* `upcoming_theatrical_date` = the movie's first US theatrical / limited date (types 2, 3) when it is after today (an earlier US date means it has opened: that's "Now"; an old film's re-release never counts because the first-release cutoff applies). *At home:* `upcoming_home_date` = the earliest announced US **digital** date (type 4) after today and ≤ 180 days out; physical dates (type 5) are skipped. The homeReleaseDate fallbacks (`homeReleaseDate`, first-seen, theatrical date, `looksLikePreorder`) are never used here. TMDB's release **note** names the service for streaming premieres ("Netflix", "Prime Video", "Hulu", "HBO Max", "Apple TV", "Disney+", "Paramount+", "Peacock", "MGM+", "AMC+", MUBI, …) → `upcoming_home_service` (our service key); an empty note = plain digital (rent / buy, service null); **a note we can't read as a known service** (festival names, "estimate", "Not an official release date", "Subtitled Version", a YouTube channel…) **makes that entry unreliable and it is ignored**. A home date earlier than the movie's theatrical date is bad data and ignored. A movie **already at home** only counts for a streaming premiere on a service it isn't on yet (Mario on Peacock, "Netflix Nov 30"). The first-release cutoff (2025-01-01) is applied to the movie's first US date, so an old movie getting a new streaming deal stays out (what shows in Coming soon will later show in Now: the list is consistent). Prod, Nov 2026: ~76 theatrical, ~67 at home (49 on a known service); one full run = ~260 TMDB requests (≈ 16 discover pages + one details call per movie, ~25 s), a typical re-run less (fresh details are skipped).
   - **Notable (junk filter for unreleased films, `SYNC_CONFIG.upcoming`):** has a poster, not adult, runtime ≥ 60 (or unknown), and TMDB **popularity ≥ 3** (no votes yet), or TMDB votes ≥ 10, or popularity ≥ 1.5 when it has a US certification / a service premiere. Wide AND notable limited releases pass; micro-releases don't.
   - **Ratings:** upcoming movies (`upcoming_theatrical_date` or `upcoming_home_date` after today, both theatrical and home coming-soon) are in the MDBList queue (`dueForRatings`, flag `upcoming`) because festival / press screenings give early Tomatometer, Popcornmeter and IMDb scores. They refresh **every 3 days** (`SYNC_CONFIG.upcoming.ratingsEveryDays`; `nextRefreshAt(..., upcoming)` ignores the future / missing home date, a movie also in theaters keeps the 2-day cadence). The queue is batched 100 ids per POST, so ~140 upcoming movies cost ~2 calls per refresh of the shared 950/day cap. A movie page view fetches a missing score on demand like any movie. Upcoming movies get no `is_listed` from this (listing still needs availability): they only show in Coming soon.

The daily job runs on **GitHub Actions** (`.github/workflows/sync.yml`, 09:00 UTC, plus a manual "Run workflow" button): it applies migrations, then runs `pnpm sync` to completion (no 60s limit). Secrets are repo secrets: DATABASE_URL, TMDB_READ_TOKEN, MDBLIST_API_KEY, STREAMING_AVAILABILITY_API_KEY. The `/api/cron/*` routes remain for manual, time-boxed runs (protected by CRON_SECRET); Vercel crons are off.

## Pages

- **`/` Home**: the list, with filters and sorting. The URL carries only the filters you changed on the page (so you can share a link); **your defaults** (services, language, review-count minimums) come from your profile (signed in) or the browser cookie (signed out) and are never written into the URL. "Reset" returns to your defaults; "Save as default" makes the page's current services / language / minimums your defaults.
  - **Sort options**: Newest (home release ↓, default) · Theatrical date ↓ · Tomatometer ↓ · Popcornmeter ↓ · IMDb ↓ · Title A–Z (ignores a leading "The", "A" or "An"). When sorting by a score, movies without that score go to the bottom; ties are broken by newest.
  - **Genre filter**: pick one or more genres; a movie matches if it has **any** of them (e.g. Horror or Thriller).
- **`/movie/[id]`**: details, all scores, where to watch (direct links), cast, more like this, release timeline, links out. **Works for any TMDB movie** (see "Any-movie pages"). Directors, writers and cast link to `/person/<id>`.
- **`/person/[id]`**: TMDB `/person/{id}?append_to_response=movie_credits,external_ids` (cached a day; `src/lib/tmdb-person.ts`). Header: photo (softly blurred as a page wash), name, main department, born (date + age, or both dates + "aged N" when deceased), birthplace, biography clamped with "Read more", links (IMDb, Instagram when TMDB has them, TMDB). Then three sections, highlights first and the long list last (modeled on IMDb / Letterboxd / TMDB):
  - **Watch tonight**: their movies you can stream in the US right now, **any year** (not only our listed ones). TMDB `/discover/movie?with_people=<id>&watch_region=US&with_watch_monetization_types=flatrate|free|ads&sort_by=popularity.desc` (2 pages, cached hours per person + provider set; `src/lib/tmdb-person-watch.ts`). `with_people` matches cast **and** crew (directing included), but also "thanks"/other crew, so for actors/directors/writers/producers only movies they're credited on in the filmography stay (`pickTonight`, strict); "Self" appearances and making-ofs are dropped. Rent/buy-only movies are not included. **Services rule**: if the viewer has services (saved on their profile, else the cookie; `getDefaults()`), the list is filtered to them (`with_watch_providers=<ids joined with |>`; service key → TMDB provider ids from `SERVICES` plus the synced `providers.service_key`, so one service can be several providers) and labelled "On your services", with an **All services** toggle (`?all=1`, page-local; the user's settings are never written to the URL). With no services (signed out, none saved, or none mappable) it shows everything that streams, labelled "Streaming now". No match on their services but matches elsewhere: "Nothing of theirs on your services right now" + the toggle. Cards are the normal `MovieCard`: our data (scores, direct links) for movies in our DB, else a TMDB card (poster, year chip, no score strip) whose logos come from TMDB `/movie/{id}/watch/providers` (US flatrate/free/ads, cached a day, at most 24 movies, 6 requests at a time) mapped onto our services and logos, linking to the movie's TMDB watch page. No MDBList or Streaming Availability calls from this page. 12 shown, "Show all N" for the rest (client-side, all already in the page). The line under a title is their role ("Cooper · Director").
  - **Known for**: ~8 poster cards (a swipeable row on phones): their most-voted movies in their main field (`known_for_department`: acting, directing, writing or producing credits; actors: top-billed credits first, never appearances, unreleased or posterless titles). `pickKnownFor` in `src/lib/person.ts`.
  - **Filmography** (`buildFilmography` + `src/components/person/filmography.tsx`): one row per movie (roles and jobs merged: "Cooper · Director, Writer"), adult titles and "video" extras hidden. **Role chips** (Acting / Directing / Writing / Producing, only the ones that apply, with counts; default = their TMDB department), **sort** Newest (unreleased "Upcoming" group first, then newest) or Most popular (TMDB vote count), the first 20 rows then "Show all N" (instant, in the browser). Appearances ("Self", "Himself", archive footage, documentaries/making-ofs where they only appear) are hidden behind "Show appearances (N)" (Acting only); narrators and "(uncredited)" roles stay. Rows show Tomatometer and IMDb (compact) when our DB has a score that clears the viewer's minimums (one `ratings` query by ids). The page renders the first 20 rows on the server and sends the rest as compact JSON (short keys, at most 400 rows: appearances then least-voted dropped first), so the HTML stays small even for prolific actors (Samuel L. Jackson: ~590 KB before, see the commit message for after). 404 for unknown ids and adult profiles.
- **Search**: type-ahead in the header (desktop: a compact field that grows on focus; phone: a search icon opening a full-screen sheet). Debounced 200 ms, at least 2 characters, stale requests aborted; accessible combobox (↑/↓, Enter, Esc; `aria-activedescendant`). It calls **our own route** `/api/search?q=` (`src/app/api/search/route.ts`), which asks TMDB `/search/multi` (movies and people; TV dropped) with the server-side token, so the key never reaches the browser. `q` is normalized (NFC, control/bidi characters stripped, whitespace collapsed) and must be 2–80 characters (400 otherwise); at most 60 requests/minute per IP (429; in-memory per server instance, `src/lib/ip-rate-limit.ts`); TMDB answers are cached with `use cache` (a few minutes) keyed by the lower-cased query. Movies are joined with our database in one query (`src/lib/search-db.ts`): services logos when it's on a service, "In theaters", "Coming Mar 6", or nothing. The dropdown lists people first when a person's name matches the query and no movie title starts with it ("nolan"). **`/search?q=`** (Enter or "See all results"): Movies as our poster cards (our scores and services where known; TMDB poster, year and a status chip otherwise) and People as a photo grid, each with "Load more" (TMDB pages, a server action with the same validation and IP limit); empty and error states.
- **Not found**: a proper 404 page in the site's design (also for unknown movie/person ids).
- **Now / Coming soon** (both `/` and `/theaters`): a segmented switch next to the page title (`src/components/when-switch.tsx`, the site's `Segmented` control; the title row is `PageHead`). **Now** is the page as described here; **Coming soon** (`?when=soon`) is a separate view of the same page with the same filter bar. Only `when=soon` is ever in the URL (Now = no param); the switch (`switchWhen` in `src/lib/when.ts`) keeps every filter (services, how you watch, genres, language, score minimums and review-count minimums are valid in both views); only `sort` is kept only if the target view has it (Theatrical date / Newest at home / Most popular have no twin), so settings and defaults never leak into URLs; Reset keeps the view. `when` is not a filter (no Reset / Save-as-default for it). **Saved views store the view**: `when: "soon"` is part of a view's canonical params (a Now view has no `when`), applying a view sets it back, and the Views list tags Coming soon views. No schema change (params is jsonb). Coming soon has the **same filter bar as Now**: Views, Genre, Original language (English default), **Minimum scores** (rt / pop / imdb + the review-count trust minimums, same semantics as Now: a score below its review-count minimum doesn't count, a movie with no score never passes a minimum), **How you watch** (At Home only), Sort. Sorts (`SOON_SORTS`): **Soonest** (default key `newest`; same day: most popular first), **Most anticipated** (`popular`, TMDB popularity), **Tomatometer**, **Popcornmeter**, **IMDb rating** (best first, movies with no trusted score last, ties soonest first) and **Title A–Z**. **At Home → How you watch** maps to the kind of arrival (`soonTypeCond` in `src/lib/movies-query.ts`): *Subscription* = a streaming premiere on a known service that is not free (`upcoming_home_service` set), *Free* = a premiere on a free service (`FREE_SERVICE_KEYS` in `src/lib/services.ts`: Tubi, Pluto TV, The Roku Channel), *Rent* / *Buy* = a plain digital release (no service named); several types match any; it combines with the services strip. Soonest groups the grid by **week** (Friday–Thursday: "This week", "Next week", then "Fri, Dec 5"; `src/lib/coming-soon.ts`, labels computed on the server). Week grouping applies to Soonest only (the other sorts are a flat grid). No rail. Cards: the **normal score strip, exactly like Now** ("No scores yet" when a movie has none), the date as the chip ("Tomorrow", "In 3 days", "Fri Dec 5"), the desktop-hover trailer ▶ and Want to watch as usual. **In Theaters → Coming soon**: movies with `upcoming_theatrical_date` after today (listed under "Opening soon"); they move to Now by themselves when the date arrives (the theaters step flags them). **At Home → Coming soon** ("Arriving soon"): movies with `upcoming_home_date` after today; the line under the title reads "On Netflix · Dec 12" (+ the service logo, not a link) or "Digital · Dec 9"; the **services strip** applies when the service is known (a movie whose date has a known service shows only if that service is selected; plain digital dates show for everyone), strip counts = premieres on that service. Empty state: "Nothing announced yet. Home release dates are usually announced one to two weeks ahead."
- **`/theaters` (In Theaters)**: US movies playing in theaters now, same design language and the same filter infrastructure as Home (`scope: "theaters"` in `src/lib/movies-query.ts`, `FiltersProvider`, `Controls`, `MovieList`). Header nav "In Theaters" is live. No services strip and no "How you watch" (those are about streaming). Filters: Genre, Original language (English by default), Minimum scores (and the review-count minimums), Sort. **Sorts** (`THEATER_SORTS` in `src/lib/movie-filters.ts`): Newest in theaters (US theatrical date ↓, default), Tomatometer, Popcornmeter, IMDb rating, Title A–Z, Most popular (TMDB popularity). URL/defaults behave exactly like Home (the URL holds only changes; defaults never leak in; `?sort=popular` is valid only here, `?sort=theatrical` only on Home). A rail on top, **"Opening this week"** (theatrical date in the last 7 days, same component as "New this week"), then the grid ("Earlier") with endless scroll for 3 pages and "Load more". Cards show the **theatrical** date on the poster chip ("Today", "3 days ago", "Opened Nov 20"; `theatricalChip` in `src/lib/format.ts`), the scores, and no service logos; a movie that is also streaming/for rent gets a small "Also at home" marker (it still appears on Home too). No showtimes (no good free source).
- **Movie page, "In theaters" state** (`src/lib/movie-status.ts`, one helper): "In theaters now · opened Nov 20" at the top of *Where to watch*, with "Not at home yet." when nothing is available at home, or above the offers when it is also at home.
- **`/sign-in`, `/library`, `/settings`, `/notifications`**: accounts, see below.
- **`/friends`, `/u/[handle]`**: friends, profiles, activity feed (see "Social").
- Skipped: About page (credits stay in the footer), per-service/genre pages (filters + shareable URLs cover them).

## Any-movie pages

`/movie/[id]` opens for any valid TMDB movie id, not only the ones we list:
- **First view of an unknown movie**: it is fetched on the spot with the sync's `syncMovie` (`ensureMovie` in `src/sync/ondemand.ts`), which stores a normal `movies` row (release dates, availability, poster palette, trailer key). It is **only listed** (`is_listed`) if it passes the usual rules, so the Home list is unchanged. Adult titles 404. Limits: at most 20 new movies per minute per IP (in-memory, best effort) and **400 new movies per UTC day in total** (`ondemand_movies` in `sync_state`, same atomic counter), then a "try later" page; ids TMDB doesn't know are remembered for 10 minutes. The id must be digits only (≤ 8).
- **Ratings never block the page.** The page renders from what we have (TMDB details are cached); after the response (`after()`, one job per movie at a time) it looks the movie's scores up on MDBList once (`fetchRatingsOnDemand`: a single lookup, stored in `ratings` with a normal `next_refresh_at`, then `relist`), and the page quietly refreshes itself a few seconds later (`RatingsRefresh`) to show them. A ratings row that is due for a refresh is looked up again the same way.
- **MDBList budget**: page views may spend at most **120 calls/day** (`mdblist_pageviews` in `sync_state`) and never push the day's shared total (`mdblist_usage`, the same counter the daily sync uses) above **800**, so the sync always keeps ~150 of its 950-call cap. Both counters are bumped with one atomic upsert (`bumpDailyCounter`), so concurrent page views can't overspend.
- **Stale details**: a movie that isn't available (so the daily sync skips it) has its TMDB details refreshed in the background when a view finds them older than a day.
- **Status in the hero** (`releaseStatus` in `src/lib/movie-status.ts`, pure and tested; works from US release dates, so it covers movies the theaters step never saw): "Streaming on …" (or "Rent or buy on …" when it's only for rent/buy) when we have offers; else "In theaters" (the daily theaters flag `in_theaters`, or a US theatrical date within the last 120 days with no home release yet); "Coming <date>" (future US theatrical date, else future home date, else TMDB's own release date), worded by what the date is: **"In theaters Dec 5"**, **"On Netflix Dec 12"** (a streaming premiere TMDB names), **"Digital Dec 9"** (a US digital date), plain "Coming <date>" for the rest (physical / MDBList / TMDB's own); "Where to watch" then lists the announced dates ("Not out yet. In theaters Dec 4 · On Netflix Dec 18."); otherwise "Not streaming in the US". The Release section only shows an "At home" date for movies that are, or are dated to be, at home (our fallback home date equals the theatrical date and would mislead). "Where to watch" explains the empty states. Shelves, ratings and reviews work for all of them; "Want to watch" on a not-yet-streaming movie arms the existing "now streaming" notification.

## Review-count thresholds

MDBList gives a count with every score (confirmed in its API: e.g. Jaws `tomatoes` 97% from 102 reviews).

- A small bar on the Home page: **Min critic reviews** (RT), **Min audience ratings** (RT), **Min IMDb votes**. Starting values are guesses to tune: 20 / 500 / 1,000. Your own values are your defaults (profile / cookie, see "Defaults vs. URL"); changing them on the page only affects that URL until you "Save as default".
- A score **below its threshold is shown faded with its count** ("100% · 1 review") and is **treated as "no score"** by score filters and score sorting. So sorting by Tomatometer won't put a 1-review 100% at the top, but the movie still appears in the normal list.

## Saved views

Save the current filters under a name and bring them back with one tap ("Netflix 80%+" = services Netflix, Tomatometer ≥ 80). A signed-in feature (stored per account, so it works on every device); signed out, the **Views** pill is still there and "Save current filters as a view…" goes through sign-in (`/sign-in?next=<url>&do=saveview`), then returns to the page with the name field open.

- **Table** `saved_views` (migration `0011`, additive): `id`, `user_id` (FK `user`, cascade), `scope` (`home` | `theaters`, CHECK), `name` (1–40 characters, CHECK; cleaned with `cleanLine`; unique per user + scope **case-insensitively** via a unique index on `lower(name)`), `params` jsonb, `position`, `created_at`, `updated_at`. At most **20 views per user per page** (checked under an advisory lock, so concurrent saves can't exceed it).
- **What a view stores:** the page's **effective** params at save time (including `when: "soon"` when it was saved on Coming soon; a Coming soon view stores every filter like a Now view) (the URL on top of my defaults), in canonical form (`canonicalParams` in `src/lib/view-params.ts`, built on `parseFilters`): only keys valid for the page (`services`, `types` on Home only; `lang`, `genres`, `rt`, `pop`, `imdb`, `critics`, `audience`, `votes`, `sort` everywhere; sorts are the page's own), values normalized (sorted lists, clamped numbers, junk and unknown keys dropped), "off" filters left out; language and the three review-count minimums are always written out, so a view keeps its meaning if my defaults change later.
- **Applying** (`viewToUrlParams`): every filter key the page has is set to the view's value, or back to default / off when the view doesn't have it (so nothing from the previous filters lingers), through `applyChanges`, so values equal to my defaults stay **out of the URL** (defaults never leak into URLs, as before). Sort is part of the view.
- **Matching** (`matchesView`): the page's effective params canonicalized and compared with each view's. The matching view's name is the Views pill's label (inverted like the other active pills) and gets a check in the list.
- **UI:** a **Views** pill first in the filter bar (same popover / bottom sheet as the other pills; `src/components/filters/views-pop.tsx`): the views of this page (click to apply), a "⋯" per row (Rename, Update to current filters, Delete with an Undo toast), and "Save current filters as a view…" (inline name field; Enter saves, Esc cancels; a duplicate name says so and offers **Replace it**). **Settings → Saved views** lists both pages' views with rename, delete (confirm) and move up / down (`src/components/account/saved-views-settings.tsx`).
- **Server:** `src/app/view-actions.ts` (session user only, zod, rate limit bucket `views` 30/min, result objects), data access in `src/lib/saved-views.ts` (every statement scoped to the session's user id; other users' views are "not found"). Names are plain text, rendered only as React text.

## Accounts, shelves, ratings, reviews & notifications

**Sign-in**: [Better Auth](https://www.better-auth.com) (the Auth.js team's recommendation for new projects) with the Drizzle adapter on our Postgres. **Google and Apple only**, no passwords, no allowlist. Route `src/app/api/auth/[...all]/route.ts`; server config `src/lib/auth.ts`; sessions are read in server components with `getSessionUser()` (`src/lib/session.ts`). Without `BETTER_AUTH_SECRET` and at least one provider's keys, accounts are off (no button, no controls, no session lookups, nothing breaks). Setup: `docs/oauth-setup.md`. Apple's client secret is a JWT we sign from the `.p8` key at runtime (no 6-month renewal).

**Shelves (Goodreads-style)**: each title has ONE status per user: **Want to watch** (the watchlist), **Watching**, **Watched**. A **star rating** (0.25–5 in quarter-star steps) and a **review** (plain text, ≤ 5,000 characters, edit/delete, created/updated times, visibility `private | friends | public`, default `friends`) can be added at any time. Rating or reviewing a title that isn't shelved puts it on **Watched** (Goodreads does the same); removing a title from the shelves also deletes its rating and review (the UI asks first).

**Tables** (migrations `0006`, `0007`; additive except that `0007` replaces the empty `watchlist` table, copying any rows into `user_titles` first): Better Auth's `user`, `session`, `account`, `verification`, `rate_limit`; and ours, all `ON DELETE CASCADE` from `user`:
- `user_titles`: `(user_id, media_type, tmdb_id)` primary key (`media_type` is `movie` today, `tv` reserved: TV is a later phase), `status`, `added_at` (first shelved), `status_changed_at` (library sort order), `watched_at`, `available_at_add`, `notified_at` (for notifications), `rating` (quarters 1–20, CHECK-constrained), `rated_at`, `review`, `review_visibility`, `review_created_at`, `review_updated_at`. `tmdb_id` is **any TMDB id** (no foreign key to `movies`): shelving a movie we don't know yet fetches it with the sync's `syncMovie`, which stores a normal `movies` row (`is_listed = false` when it isn't in our list); that row is what the library shows and the daily sync re-checks. CHECK constraints guard status, media type, rating range, review length and visibility in the database itself.
- `user_settings`: `services text[]`, `languages text[]` (NULL = built-in English, empty = any), `min_critics` / `min_audience` / `min_votes` (NULL = built-in), plus social-ready `handle` (unique, `^[a-z0-9_]{3,20}$`, reserved words blocked, assigned automatically at sign-up and editable) and `watchlist_visibility` (reserved for who may see the shelves; `private` for now). The display name is `user.name` (≤ 50 characters).
- `notifications`: id, user_id, `type` (`now_streaming`, `now_in_theaters`, `friend_request`, `friend_accepted`), `media_type`, `tmdb_id`, `payload` jsonb (title, poster, service names), `created_at`, `read_at`; unique (user, type, media type, title) so reruns never double-notify.
- `write_limits`: per-user, per-minute write counters (our rate limiter).

**Defaults vs. URL** (`src/lib/defaults.ts`, resolved on the server by `getDefaults()` in `src/lib/user-prefs.ts`): effective filters = built-ins < my defaults < the URL. My defaults = the profile if it has anything, else the `matinee_prefs` cookie. The first time a signed-in user has no profile but has cookie prefs, the cookie is copied into the profile. Changing a filter on the page writes only that change into the URL (and removes it again if it equals the default; "no services" under default services is an explicit `?services=`); defaults never leak into query params. Settings edits the profile; "Save as default" on the home page saves the page's pref filters to the profile (signed in) or the cookie (signed out). "Reset" returns to the defaults.

**Notifications** (`src/sync/watchlist.ts`, a step of every `runSync` call, so part of the daily GitHub Actions job): (1) every title on someone's **Want to watch** shelf that isn't available yet and wasn't checked in the last ~20 h is re-fetched from TMDB (respecting the run's deadline); (2) every such title that is now available, wasn't when it was shelved (`available_at_add = false`) and hasn't been announced gets one `now_streaming` notification per user, and `user_titles.notified_at` is set. Moving a title to Watching / Watched cancels it; moving it back to Want to watch re-arms it (only if it isn't streamable right then). **"Now in theaters"** (`notifyNowInTheaters` in `src/sync/watchlist.ts`, same step): a Want-to-watch movie whose US theatrical date has arrived (opening day; a missed run still announces it for 7 days) gets ONE `now_in_theaters` notification ("<title> is now in theaters.", payload title + poster, links to the movie page) if the user saved it **before** opening day (status change date in New York time < theatrical date) and it isn't already streamable (a day-and-date release gets "now streaming" instead). It is a separate type, so `notifications_unique` (user, type, media type, movie) keeps it to one per type and the movie can still send "now streaming" later; `user_titles.notified_at` stays the "now streaming" marker only. In the app: a bell with the unread count in the header (a dot on the avatar on phones), `/notifications` (opening it marks everything read).

**UI**: header "Sign in" / avatar menu (Notifications, My movies, Settings, Sign out). **Signed-out visitors see every control**; using one goes to `/sign-in?next=<page>?do=<action>` and, after signing in, returns to the page and completes the action (shelve, rate; "Write a review" opens the editor). Movie page: a **Want to watch** button (one click) that, once set, shows the current shelf and opens a small menu (Want to watch / Watching / Watched / Remove); below it "Your rating" (5-star control with quarter precision: pointer position, drag, arrow keys step 0.25, Clear) and "Your review". Poster and rail cards: the same bookmark on desktop hover (touch: movie page only). **`/library` ("My movies")**: tabs Want to watch (default) / Watching / Watched with counts, newest change first, "Added Nov 20" / "Started …" / "Watched Nov 21 · 4.25★", a "Now streaming" badge on Want-to-watch items that became available. `/settings`: display name, handle, services (searchable), languages, review-count minimums, delete account. `/watchlist` redirects to `/library`.

**Security rules for everything users type or send** (reviews, display name, handle, settings, ratings):
- Every input is validated on the server with zod schemas (`src/lib/validation.ts`): types, enums, lengths (review ≤ 5,000, name ≤ 50, handle regex + reserved list, rating an integer 1–20), then trimmed, Unicode-normalized (NFC) and stripped of control, zero-width and direction-override characters. The database has matching CHECK constraints.
- Text is stored as plain text and **only rendered as text through React** (auto-escaped; line breaks via `white-space: pre-wrap`). No `dangerouslySetInnerHTML`, no markdown→HTML, no user-supplied URLs in `href`/`src`.
- Only Drizzle parameterized queries; no string-built SQL.
- Authorization: the user id always comes from the server-side session (`getSessionUser()`), never from the request; every statement in `src/lib/titles.ts` / `profile.ts` is scoped to that id, so nobody can read or change another user's shelves, ratings or reviews.
- CSRF: Next.js server actions (origin-checked POSTs), Better Auth's origin checks and same-site cookies.
- Rate limits: 60 writes/min, 10 review writes/min, 20 settings writes/min, 5 account actions/min per user (`src/lib/rate-limit.ts`, in Postgres); Better Auth's own limiter on `/api/auth/*` (20/min, 10/min to start a sign-in, per IP, stored in Postgres).
- Headers (`next.config.ts`): Content-Security-Policy (self; images from TMDB and Google avatars; YouTube no-cookie frames; no objects, framing only by our own pages (`frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`: other sites can't frame us, but the 390px design-lab frame works), `base-uri`/`form-action` self; `'unsafe-inline'` for scripts is needed because pages are prerendered and can't carry a per-request nonce), `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS. The static design mocks (`/design-lab`, `/design-review`) are exempt.

**Next phases**: *social*: done, see "Social" (friends, profiles, activity feed, blocks). *TV series*: `media_type = 'tv'` in `user_titles` and `notifications` (the keys already include it), a TV sync, TV pages. *Push / email*: `notifications` is the outbox; a sender job reads rows not yet delivered on a channel and records that in a `notification_deliveries` table, plus a `push_subscriptions` table (Web Push) and the user's email (Apple relay addresses need the domain registered, see `docs/oauth-setup.md`). The Search and Theaters pages will add not-yet-streaming movies to the same shelves.

## Social (friends, profiles, activity)

**Model: mutual friends**, like a private friend group (not one-way follows). Someone sends a request, the other accepts or declines; a friendship is one row either way round. Sign-in is required for everything social (a signed-out visit to `/friends` or `/u/<handle>` goes to `/sign-in?next=…` and back).

**Tables** (migration `0009`, all `ON DELETE CASCADE` from `user`): `friendships` (`requester_id`, `addressee_id`, `status` pending | accepted | declined, `created_at`, `responded_at`; unique index on the unordered pair `least(a,b), greatest(a,b)`; CHECK requester <> addressee; indexes on (addressee, status) and (requester, status)), `user_blocks` (`blocker_id`, `blocked_id`, PK pair, CHECK not self, index on blocked), and two new `user_settings` columns: `shelves_visibility` (private | friends | public, default **friends**) and `default_review_visibility` (default friends). The old `watchlist_visibility` is unused. Notification types `friend_request` and `friend_accepted` (payload: who; the page resolves their current handle and name).

**Pages**
- **`/friends`**: search box (type-ahead), invite-link copy button (`/u/<handle>`), tabs **Activity** (default), **Friends** (list, Remove), **Requests** (Received: Accept / Decline; Sent: Cancel). The avatar menu has **Friends** (with a count of pending requests) and **My profile**; the bell count includes friend notifications.
- **`/u/[handle]`**: avatar, name, @handle, counts (watched / want to watch / ratings) and tabs Watching, Want to watch, Watched, Ratings, Reviews. Add friend / Requested · Cancel / Accept · Decline / Friends · Remove, and Block. Your own profile shows everything plus "Edit profile" (Settings). A missing handle and a blocked one (either direction) are the same 404.
- **Movie page**: a "Friends" section (friends who have the movie: shelf, rating, review) and "Friends' average" next to your rating when ≥ 2 visible ratings.
- **Settings**: Privacy (who can see my shelves and ratings: only me / friends / everyone; default visibility of new reviews) and Blocked users with Unblock.

**Privacy rules** (`src/lib/social.ts`, one place): relation of the viewer = self / friend / none. *Shelves and ratings* follow the owner's `shelves_visibility`; *each review* follows its own `review_visibility` (private: only the owner; friends: friends; public: any signed-in user). "Everyone" never means signed-out visitors. Non-friends see only public reviews (and public shelves) plus the Add friend button; counts show only what you may see. Blocking deletes any friendship or request and hides both people from each other (profile 404, search, feed, requests).

**Activity feed** (`getActivity`): derived from friends' `user_titles` (`status_changed_at`, `rated_at`, `review_updated_at`), last 30 days, one entry per friend and movie (its latest change, with their rating / review excerpt when visible), 20 per page (Newer / Older).

**Security**: user id always from the session; people are addressed by @handle only (never ids or emails in the client); zod on every input; search is prefix-only on handle / name / name words, ≥ 2 characters, ≤ 20 results, rate-limited (30/min); friend requests limited to 20/hour; other friend writes 60/min; duplicate requests are idempotent; a declined request stays invisible to the requester (shown as pending) so it can't be re-sent; all names and reviews render as React text only. Tests: `src/lib/friends.test.ts`.

## Stack

- Next.js (App Router, TypeScript), Tailwind
- Postgres on Neon (via Vercel), using a simple query library (e.g. Drizzle)
- GitHub Actions for the daily job (Vercel hosts the site only)

## Accounts & setup (your to-do list)

1. **GitHub**: a repo for the project (Vercel deploys from it).
2. **Vercel**: free "Hobby" account; sign in with GitHub.
3. **TMDB API key**
   - Create an account at themoviedb.org → Settings → API → request a key → choose **Developer / personal, non-commercial**.
   - Copy the **"API Read Access Token"** (the long one).
4. **MDBList API key**
   - Log in at mdblist.com (it uses a Trakt/other login) → **Preferences** → API key.
5. **Neon Postgres**
   - In Vercel: your project → **Storage** → **Create Database** → Neon (free). Vercel adds `DATABASE_URL` for you.
   - Can be done once the project exists on Vercel. I'll walk you through it then.
6. *(Optional)* **OMDb key**: omdbapi.com/apikey.aspx → free tier → click the activation link in the email.

Environment variables the app will need:

```
TMDB_READ_TOKEN=...
MDBLIST_API_KEY=...
DATABASE_URL=...        # from Neon
CRON_SECRET=...         # any long random string; protects the daily job
STREAMING_AVAILABILITY_API_KEY=...  # Movie of the Night (developers.movieofthenight.com): direct watch links
OMDB_API_KEY=...        # optional
BETTER_AUTH_SECRET=...  # accounts: signs session cookies (openssl rand -base64 32); also set in Vercel
GOOGLE_CLIENT_ID=...    # accounts: see docs/oauth-setup.md (also GOOGLE_CLIENT_SECRET, APPLE_*, BETTER_AUTH_URL)
```

Put them in `.env.local` for local dev (never committed) and in Vercel → Project → Settings → Environment Variables.

## Required credits (in the footer)

- TMDB logo + "This product uses the TMDB API but is not endorsed or certified by TMDB."
- "Streaming data provided by JustWatch."
- "Streaming links by Streaming Availability API by Movie of the Night" (link to movieofthenight.com/about/api), required by their terms when the data is public.
- Credit for MDBList (and OMDb if used).

## Open risks

- **MDBList's counts can be slightly behind RT's site**, like its scores. The RT audience count may not match exactly what RT displays (RT shows rounded/"verified" counts).
- **New RT scores can lag** a few days on MDBList/OMDb. We show "no score yet" instead of hiding the movie, unless a score filter is on.
- **TMDB's digital dates can be missing.** Our own "first seen" date covers this from launch day onward.
- **Free API terms are non-commercial.** Fine for personal use; would need paid licenses if it ever made money.

## Build order

1. Next.js app + database tables + local `.env.local`
2. Daily job: TMDB candidates → details → save
3. Daily job: MDBList scores
4. Home page: list, filters, sorting, endless scroll
5. Deploy to Vercel, connect Neon, turn on the cron
6. Tune the junk filter against real data
7. Later: movie detail page, Theaters page (done)
8. Accounts: sign-in, shelves, ratings, reviews, notifications, settings, security headers (done); social (done); TV and push next
