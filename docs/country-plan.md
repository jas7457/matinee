# Per-country streaming availability (US + Canada, more later): plan

Status: **built** (2026-11-30/12-01; the rules as shipped are in PLAN.md → "Countries"). Written against `origin/main` @ `cb0795f`.

**Where the build differs from this plan** (owner's decisions of the same day and what building showed):
- Fallback dates are **marked in the UI** (asterisk chip + footnote, "(US date)" in text) and stored as `home_date_fallback` / `upcoming_home_fallback`; theaters / "now in theaters" / announced theatrical dates are strictly the country's own (open question 1: option a + markers).
- No feature flags, no `COUNTRY_PREVIEW`, no geo-IP (questions 2 and 3): Canada was synced first with `selectable: false`, checked with `pnpm verify:country` and local pages, then made selectable for everybody.
- **Dual-write is done by database triggers**, not in code: `title_country_movie_sync` / `_show_sync` mirror the legacy US columns into the US `title_country` row, so every writer of those columns (sync, theaters, Coming soon, relist, tests) stays in step with no code change; other countries are written by `syncMovie` / `syncShow` / the theaters and Coming soon steps. Consequence: `movies.is_listed` / `is_available` stay "the US", not "any country" (§3.1); the sync's queues use EXISTS over `title_country` (`src/sync/country-sql.ts`) instead. A third trigger pair deletes `title_country` rows with their title (replaces the orphan sweep).
- The bootstrap runs as a manual GitHub workflow (`country-bootstrap.yml`: `bootstrap`, `discover`, `repair`, `finish`), because per-title writes from a laptop were ~3× slower than from Actions.
- Hover-preview certification per country (§5) and Canadian direct links (§8) are **not built** (the preview shows the US rating; Canadian logos open TMDB's watch page).
- The welcome-form country row was dropped with geo-IP (the choice is Settings → Browsing and the footer).

**S7 follow-up (the cleanup, not done; order from the review):**
1. Write the US `title_country` row directly from `syncMovie` / `syncShow` and the theaters / Coming soon / relist steps (today the mirror triggers copy the legacy US columns into it).
2. Move the sync's readers off the legacy columns: `theaters.ts`, `upcoming.ts`, `links.ts`, `retention.ts`, `collections.ts`, `ondemand.ts`, `run.ts` (the ratings queue, ~line 741) read `title_country` (the "anywhere" fragments in `country-sql.ts` already do it for most of them).
3. Migrate the tests that seed the legacy columns to seed `title_country`.
4. Only then: drop the mirror triggers, stop writing the legacy US columns, drop the legacy columns and the `'US'` defaults of the `country` columns (≥ 2 weeks after step 3 shipped, with `pnpm verify:country` clean).

Original text follows.

## 0. The idea in one screen

- Everything that is a fact about the **title** stays single-copy (title, poster, scores, genres, cast, episodes, collections, links quota, all user data).
- Everything that is a fact about **where/when it is watchable** gets a `country`:
  1. `availability`, `show_availability`, `watch_links`, `title_departures` get `country` (part of the key; existing rows = `'US'`).
  2. **One new small side table `title_country`**, keyed `(media_type, tmdb_id, country)`: availability flags, per-country release dates, in-theaters and "coming soon" fields. The US values move there too, so US and Canada run through the same code path.
- A country is **configuration** (`src/lib/countries.ts`): code, name, TMDB region, time zone, Streaming Availability country, `sync` (collect data) and `selectable` (users may pick it). Adding a country later = one entry + a bootstrap run.
- The user's country is a **server-side setting** (`user_settings.country`, cookie for signed-out visitors), read next to the other defaults and passed **explicitly (required parameter)** to every function that reads availability or dates, so a forgotten call site is a type error, not a leak.
- No per-country service list: services stay global; a service with no title in the viewer's country is simply not offered (the existing "services with at least one listed title" query gets a country condition).
- Canada starts **without** direct "open in app" links and **without** departure alerts (§8).

## 1. What I verified (code, TMDB, prod counts: read-only)

**TMDB returns every country in the call we already make.** `tmdb.getMovie` = `/movie/{id}?append_to_response=release_dates,watch/providers,…` and `getTv` = `/tv/{id}?append_to_response=watch/providers,content_ratings,…`.
Checked live on John Wick 4: `watch/providers.results` has **73 regions** (CA: Crave, Club Illico, Starz/Crave Amazon channels; rent: Apple TV, YouTube, Amazon Video, Plex…) and `release_dates.results` has **61 countries** (CA: one entry, `14A`, type 3). Today `extractAvailability` reads `results.US` and `extractUsReleaseDates` reads `iso_3166_1 === "US"` and **throw the rest away**. So **per-title detail calls do not increase**: the same call yields every country.

**TMDB's Canadian *dates* are much sparser than its Canadian *availability*** (this drives the design):

| Query (today) | US | CA |
|---|---|---|
| `now_playing?region=` | 423 | 103 |
| discover theatrical, last 60 d | 739 | 174 |
| discover upcoming theatrical / digital | 337 / 232 | 58 / 37 |
| discover `region=` + release types, 2025+ | 6,306 | 1,261 |
| discover `watch_region=` (any monetization), primary date 2025+ | 8,701 | 7,233 |
| streaming, ≥100 votes, all years | 17,604 | 14,418 |

So availability is nearly complete for CA, but CA release dates (digital/physical especially) are often missing. Discovery for CA must key on `watch_region=CA` (+ `primary_release_date`), **not** on `region=CA` + `with_release_type` like the US passes do.

**Overlap with our catalog** (full pulls of `/discover/movie?watch_region=CA`, at the junk filter's era vote bars, 2000 → 2026, compared with prod):
- 15,263 CA candidates; **12,751 (84%) are already listed**; 2,214 unknown to the DB.
- A 201-title sample of those 2,214: **150 have no release date in CA *or* the US** (foreign titles; they fail the junk filter's "first release ≥ 2000" rule today as well), 148 are already on a US service, 1 has runtime < 60, **50 would pass** (25%). So CA adds roughly **+550 movies** (500–700), not 2,200.
- TV (same method, every first-air year at the TV era bars): 6,191 CA candidates, **6,114 already listed**, **77 unknown**. TV barely grows.
- `release_dates`/`watch/providers` provider ids: CA has 137 providers, 36 not in the US list (Crave 230, CBC Gem 314, ICI TOU.TV 146, Club Illico 469, Prime Video **119**, Paramount+ **531**, "Paramount Plus Basic with Ads" 2304, Crave Amazon Channel 2604…). `mapProvider` already maps 119/531 by id and strips " Amazon Channel" / "with Ads" suffixes by name, so Prime/Paramount/Disney/Netflix/Apple/Tubi merge into the same service keys; Crave, CBC Gem, TOU.TV… become their own services automatically (key = slug).

**Prod today** (Neon, 83 MB of 500 MB): 19,504 movies (14,831 listed, 18,923 available, 85 in theaters, 135 with an upcoming date), 6,832 shows (6,702 listed), `availability` 198,239 rows (25 MB incl. 12.8 MB of indexes; 18,924 distinct movies), `show_availability` 28,885 rows (3.9 MB), `watch_links` 8,221, `providers` 341, `services` 284, 8 users (3 with saved services).

**Streaming Availability API** (1,000 calls/month shared): `GET /shows/{id}` takes `country` as an *optional* parameter and, per the docs, returns every country's `streamingOptions` when it is omitted; `/shows/search/filters` (catalog sweeps) and `/changes` (departures) need one country per call. Verify the first with one real call in phase 2 (costs 1 of the month's calls).

## 2. Country configuration (`src/lib/countries.ts`, new)

```ts
export const COUNTRIES = {
  US: { name: "United States", short: "the US", tz: "America/New_York", tmdb: "US", sa: "us", sync: true,  selectable: true  },
  CA: { name: "Canada",        short: "Canada", tz: "America/Toronto",  tmdb: "CA", sa: "ca", sync: false, selectable: false },
} as const;
export type CountryCode = keyof typeof COUNTRIES;
export const REFERENCE_COUNTRY: CountryCode = "US";   // date fallback (§4.2), default for everybody
export const DEFAULT_COUNTRY: CountryCode = "US";
export const syncCountries = () => (Object.keys(COUNTRIES) as CountryCode[]).filter((c) => COUNTRIES[c].sync);
export const selectableCountries = () => … filter((c) => COUNTRIES[c].selectable);
export const parseCountry = (v: unknown): CountryCode | null => …;   // upper-case allow-list, anything else → null
export const todayIn = (c: CountryCode, now = new Date()) => …;      // replaces todayUS() where the country matters
```

Two flags on purpose: `sync` (we collect its data) comes first so we can bootstrap and look at numbers before `selectable` (users can pick it) is switched on. Adding a third country later (checklist in §11) is one entry + `sync: true` + the bootstrap script.

## 3. Schema

### 3.1 Tables and columns

**Existing tables, additive columns** (`country text NOT NULL DEFAULT 'US'`, `CHECK (country ~ '^[A-Z]{2}$')`):

| Table | Key change | Why |
|---|---|---|
| `availability` | PK `(movie_id, provider_id, type)` → `(movie_id, country, provider_id, type)`; replace `availability_provider_idx(provider_id)` by `(provider_id, country)` | per-country offers |
| `show_availability` | same | same |
| `watch_links` | PK `(movie_id, service_key, type)` → `(…, country)` | US links must never be shown to a CA user; CA links can come later (§8) |
| `title_departures` | unique index gets `country` | CA users must never get US departure alerts (§8) |
| `user_settings` | `country text NULL` (NULL = `DEFAULT_COUNTRY`), `CHECK` format | the setting |

The default `'US'` stays through the dual-write period (so old code that inserts without a country keeps working) and is dropped in the cleanup migration, so a later bug can't silently write a US row.

**New: `title_country`** (one table for movies and shows, as decided; no FK because it points at two tables, so cleanup is explicit, §3.4):

```text
media_type            text    NOT NULL  ('movie'|'tv')
tmdb_id               integer NOT NULL
country               text    NOT NULL
-- availability (every title)
is_available          boolean NOT NULL default false   -- on ≥1 service (stream/free/rent/buy) in this country; movies: not a pre-order
is_listed             boolean NOT NULL default false   -- passes the junk filter FOR THIS COUNTRY (its availability + its anchor date; votes/runtime are global)
first_seen_available  date                              -- first day OUR sync saw it available here (see §4.4 bootstrap)
certification         text                              -- "14A", "R", "TV-MA" … (movies: release_dates; shows: content_ratings)
-- movies only (NULL for tv)
theatrical_date       date   -- TMDB types 2,3 for this country (fallback §4.2)
digital_date          date   -- type 4
physical_date         date   -- type 5
first_release_date    date   -- earliest of the three: "Released" filter, era, catalog floor (replaces first_us_release_date per country)
home_release_date     date   -- homeReleaseDate() with this country's inputs
in_theaters           boolean NOT NULL default false
in_theaters_since     date
in_theaters_checked_at timestamptz
upcoming_theatrical_date date
upcoming_home_date       date
upcoming_home_service    text
upcoming_checked_at      timestamptz
updated_at            timestamptz NOT NULL default now()
PRIMARY KEY (media_type, tmdb_id, country)
```

Indexes (mirrors of the existing `movies_*` ones, country first because every browse query filters on it):
`(country, media_type, is_listed, home_release_date)`, `(country, media_type, is_listed, first_release_date)`, `(country, media_type, in_theaters, theatrical_date)`,
partial `(country, upcoming_theatrical_date) WHERE … IS NOT NULL`, partial `(country, upcoming_home_date) WHERE … IS NOT NULL`, `(country, media_type, is_listed, is_available)` (TV "Now").

**Stays on `movies` / `shows` (single copy):** everything TMDB/MDBList says about the title, `mdblist_digital_date` (MDBList has no country; it is only used through the reference-country fallback), `details_fetched_at`, `links_*`, collection fields, `shows.latest_season_*`, `next_season_*`, `next_episode_air_date` (TMDB TV air dates have no per-country version).

**Meaning change (documented in `schema.ts`, no rename):** `movies.is_listed` / `movies.is_available` / `shows.is_listed` / `shows.is_available` become **"in any synced country"** (OR, kept up to date by `syncMovie` / `syncShow` / `relist`). All the non-browsing consumers (retention, links candidates, backfill, collections, ratings queue, search's "known title") keep working unchanged. **Browsing and display never read them**; they read `title_country` for the viewer's country (enforced by a test, §9).

`movies.first_us_release_date` stays as the title's headline year (page title, hero meta) and for era-based refresh tiers. It is the reference country's anchor, falling back to any country's.

### 3.2 Size estimate

| | rows | size (heap + indexes) |
|---|---|---|
| `availability` CA (~15k titles × ~6.5 offers; CA has fewer rent/buy stores than the US's ~10) | ~100k | +15–18 MB |
| `show_availability` CA (~6.2k × ~3) | ~19k | +2.5 MB |
| `title_country`: US 19.5k movies + 6.8k shows, CA ~16k + ~6.3k | ~49k | ~6 MB |
| +~550 CA-only movies / +77 shows (titles, genres, ratings, ~5 KB) | | +3 MB |
| `watch_links` CA (later, only free-riding lookups) | ≤ 8k | ≤ 1 MB |
| **Total** | | **≈ +30–35 MB (83 → ~115 MB of 500)**; each further country ≈ +30 MB |

### 3.3 Migration order (never breaks prod)

Migrations are applied by hand against prod (`pnpm db:migrate`, `.env.local` = prod) **before** the push that needs them, and again by the workflows' "Apply pending migrations" step. Every step is additive until the last.

1. **Migration A (additive, one file, hand-edited after `drizzle-kit generate`)**: the five column additions + PK/index swaps + `CREATE TABLE title_country` + **backfill of the US rows in SQL** (`INSERT … SELECT 'movie', tmdb_id, 'US', is_available, is_listed, first_seen_available, NULL, us_theatrical_date, … FROM movies`; same for `shows` with `content_rating` → `certification`). ~26k rows, sub-second. The PK swaps take a short ACCESS EXCLUSIVE lock on `availability` (198k rows, ~10 MB index rebuild: a few seconds): run it when no sync run is active (`gh run list`). Old code keeps working: `country` defaults to `'US'`, only US rows exist, nothing reads `title_country`.
2. **Dual-write** (code, S1): `syncMovie` / `syncShow` / theaters / upcoming / `relist` write the old `movies`/`shows` columns **and** `title_country(US)` in the same transaction. Old columns stay the rollback path.
3. **Dual-read period** (S2): all reads switch to `title_country` (US only), shipped together with `scripts/verify-country.ts` (read-only parity check old columns vs `title_country`, per column, count + sample of mismatches) and a golden test that runs every browse query both ways on the PGlite fixtures. Run the script against prod before and after the deploy; reverting the deploy is the rollback (old columns are still current).
4. **Enable CA writes** (S4), data only; then **selectable** (S5).
5. **Cleanup migration** (S7, ≥ 2 weeks after S5, in its own commit): stop dual-writing, then drop `movies.us_theatrical_date`, `us_digital_date`, `us_physical_date`, `home_release_date`, `first_seen_available`, `in_theaters*`, `upcoming_*` and their indexes (`movies_listed_home_idx`, `movies_in_theaters_idx`, `movies_upcoming_*`), `shows.first_seen_available`, `shows.content_rating`; drop the `'US'` defaults. `movies.first_us_release_date`, `is_listed`, `is_available` stay (§3.1).

### 3.4 Retention and cleanup

- `title_country` follows its title: `retention.ts` deletes a movie/show row only when nothing references it; add the matching `DELETE FROM title_country WHERE (media_type, tmdb_id) NOT IN (…)` (orphan sweep, one statement, tested). Availability rows still cascade through their FK.
- A row is **written only when relevant**: always for the reference country (as today: every title has dates); for any other country only when it has availability there, a release date there, a flag there, or a row already exists. A title absent from `title_country(CA)` is simply "not listed in Canada".
- If a country is later turned off (`sync: false`), `syncMovie` replaces all `availability` rows of the title with the synced countries only, so its rows disappear as each title is refreshed (≤ 7 days for listed titles); a one-line retention sweep deletes the rest (`country NOT IN (synced)`).
- TMDB's 6-month rule (§1.C) is unchanged: `title_country` is rewritten with its title on every refresh, and the 150-day sweep already refreshes or deletes the title.

## 4. Sync

### 4.1 One fetch, N countries (`syncMovie`, `syncShow`)

`syncMovie` already has everything. Change the pure helpers to take a country and call them once per `syncCountries()` entry:

- `extractAvailability(movie, country)` (was hard-coded `results.US`), `extractReleaseDates(results, country)` (was `extractUsReleaseDates`), `extractReleases(results, country)` (was `extractUsReleases`), `contentRating(d, country)` (was `usContentRating`).
- `isListed(…)`, `passesBaseFilter`, `isNotable`, `homeReleaseDate`, `looksLikePreorder`, `upcomingFields` stay **pure and unchanged in signature**; they are fed one country's facts (`{theatrical, digital, physical, isAvailable, firstSeen}`) instead of `usTheatricalDate` & co. Votes, runtime, adult, era bars, the `firstSeenTrustDays`/`homeDateMaxGapDays` rules are global.
- One transaction: upsert the `movies` row, replace **all** `availability` rows of the title (delete by `movie_id`, insert one batch for every synced country), upsert one `title_country` row per country (rule §3.4), then set `movies.is_listed` / `is_available` = OR of the country rows.
- The 404 branch also clears the title's `title_country` flags and availability.
- Providers: unknown providers found in any synced country are `upsertProviders`-ed (already done for the US; `providers` is global, ids are TMDB-global).
- Cost per title: 0 extra TMDB calls; +1 upsert per extra country (~+15% DB time per `syncMovie`).

### 4.2 Dates: country first, reference country as fallback, never for "coming soon"

Because CA dates are sparse, per type: `theatrical/digital/physical(country) = own value ?? (country ≠ reference ? reference value : null)`. `first_release_date` and `home_release_date` are computed from those. Effects: a US film streaming on Crave keeps its real (US) digital date as its home date instead of "the day we first saw it"; the catalog floor and era use the earliest known date; a Canadian film with only a CA date works on its own. **Not applied (strict, CA data only):** `in_theaters`, `in_theaters_since`, `upcoming_*`, and the "now in theaters" notification, because TMDB's CA lists are thin and a guessed date would be a wrong promise (the existing rule "never guess a date"). Consequence: CA's In Theaters / Coming soon pages are shorter than the US ones (roughly a quarter to a fifth, by the table in §1) until TMDB's CA data improves; see open question 1. `mdblist_digital_date` is a reference-country value and is used only through the same fallback.

### 4.3 Discovery: finding titles that are on Canadian services but not in our US-driven catalog

All existing discover helpers hard-code `region: "US"` / `watch_region: "US"` (`tmdb.ts`). Add a `country` argument (default reference) to each and run **one extra pass set per synced country**:

| Step | US (today) | CA (new) |
|---|---|---|
| Providers / meta (`refreshMeta`, `refreshTvMeta`) | `/watch/providers/{movie,tv}?watch_region=US` | same with `CA`, merged into the shared `services` / `providers` (idempotent upsert) |
| New releases (`runDiscover`, 6 passes of `region=US` + release type + monetization) | as is | **2 passes** `watch_region=CA` + `with_watch_monetization_types` + `primary_release_date.gte=releaseCutoff` + `vote_count.gte=3` (the US passes have no vote floor because new titles have none; for CA we lean on the US passes for the bulk and use a tiny floor to skip the ~2,900 unvoted unknowns of the 7,233) |
| Back catalog (`discoverYear`, per year with the era vote bar, ≤ 60 pages) | `region=US&watch_region=US&with_release_type=2|3|4|5` | `watch_region=CA` + `primary_release_date` in the year + same bar, **no `region`/`with_release_type`** (sparse CA dates); cursor `backfill:CA`; unknown or stale titles → `syncMovie` |
| TV (`tvPasses`) | upcoming (no watch region), recent, per-year, legacy | the three watch-region passes with `watch_region=CA`; the *upcoming* pass has no region, so it runs **once** |
| Details queue | known listed titles by era tier | unchanged: the same details call refreshes every country; only the **unknown / stale** CA candidates add calls |

Candidates that fail the junk filter for CA are stored like any other non-listed title (so they are not re-fetched every cycle: `freshDetailsDays`) but get no `title_country(CA)` row unless relevant (§3.4).

### 4.4 Bootstrapping a new country (the "everything is first seen today" trap)

Turning CA on makes ~16k titles "first seen available" **today**, which would flood "Newest", smart-list "N new" counts and notifications. Therefore:
- `title_country.first_seen_available` is **left NULL while the country is bootstrapping**; `tracking_started` becomes **per country** (`sync_state` key `tracking_started:CA`, written when the bootstrap finishes, not when it starts), so `homeReleaseDate`'s "trust first-seen only if after tracking started" holds per country.
- Notifications for a country are only created once its bootstrap is marked done (`sync_state` key `country_ready:CA`); `selectable` stays false until the owner has looked at the numbers.
- **Bootstrap script** `pnpm sync:country-bootstrap CA` (resumable, cursor `country_bootstrap:CA`, own `workflow_dispatch` job or run locally): for every title we hold, `getMovie`/`getTv` once and write only the CA rows (`availability`, `title_country`; no palette, genres or trailer work: ~2–3× cheaper than `syncMovie`), listed/available first. ≈ 19.5k movies + 6.8k shows ≈ 26k TMDB calls ≈ 22 min of API at our 20 req/s throttle, realistically 30–60 min including DB writes (TV fill measured ~5 shows/s): fits one 60-minute job, resumes if cut. The normal tiered refresh would also fill listed titles in ≤ 7 days, so the script only makes the first look immediate.

### 4.5 Theaters, Coming soon, Back catalog (per country, own cursors)

`runTheatersSync`, `runUpcomingSync`, `runBackfillSync` take `{ country }`; the US keeps its existing `sync_state` keys (`theaters`, `upcoming`, `backfill`), others get `theaters:CA` etc. Candidates:
- Theaters CA: `/movie/now_playing?region=CA` + `/discover/movie?region=CA&with_release_type=2|3&release_date` window (`tmdb.nowPlayingMovies` / `discoverTheatrical` get a `country`). ~100 + ~170 candidates, of which most are already in the DB (`syncMovie` skipped when fresh). `isInTheaters` / `applyFlags` / `clearDropped` / `theatersPendingCond` are scoped to `title_country(country)`; the "today" they compare against is `todayIn(country)`.
- Upcoming CA: `discoverUpcoming({ region: "CA" })`: 58 theatrical + 37 digital candidates; `upcomingFields` fed by CA releases only (§4.2). `clearPassed` per country.
- Back catalog CA: §4.3.
- `runSync` order is unchanged; the country loop sits inside each step, each country getting a share of the step's budget (US first).

### 4.6 TV availability and notifications

`syncShow` does the same per-country split (`title_country` for `tv`: `is_available`, `is_listed`, `first_seen_available`, `certification` from `content_ratings`); season / episode dates are global (TMDB has no per-country air dates), so **Coming soon (TV)**, `tv_new_episodes`, `tv_season_*` stay country-free and only `listed`/`available` are per country. `isShowListed` is fed the country's `isAvailable`. Known limit (documented in the UI line "Dates are US air dates", reworded to "Air dates are the original ones"): a show whose Canadian service gets episodes later is announced on the original date.

### 4.7 Run time and rate limits

- **Details calls**: +0 steady state (one call → all countries); one-off bootstrap ≈ 26k calls; +~630 titles' full `syncMovie`/`syncShow` for CA-only titles (a few minutes).
- **Discover pages added per cycle** (US today: a few hundred movie pages for new releases, 25 back-catalog years × ≤ 60, ~400 TV pages every 12 h): CA movies new-release ≈ 60 pages, back catalog 25 years × ~35 ≈ 900 pages per 14-day rescan, TV ≈ 330 pages per 12-h cycle. At our 50 ms throttle that is **≈ +20–60 s per run**, far below the `sync` job's 60-min and `sync-tv`'s 75-min timeouts; the budget shares in `config.ts` keep new releases first. TMDB's limit (~50 req/s, no daily cap) is not approached (we stay at 20/s).
- The first full CA back-catalog pass is resumable like the US one (a few runs).
- MDBList: CA-only titles are ~630 → ~7 batch calls once; the 950/day cap and the 300/250 sub-caps are untouched. OMDb and push: unaffected.
- Streaming Availability: no new calls in v1 (§8).

## 5. Reads: every place that touches availability or dates

Rule: a function that reads per-country data takes `country: CountryCode` as a **required** parameter (no default), threaded from the page/action. Browse joins `title_country tc ON tc.media_type='movie' AND tc.tmdb_id = movies.tmdb_id AND tc.country = $country` and uses `tc.is_listed`, `tc.home_release_date`, `tc.theatrical_date`, … instead of the `movies` columns; `availability` conditions add `availability.country = $country`.

| Reader | File | Change |
|---|---|---|
| Browse At Home / Theaters / Coming soon: filters, counts, order, chips | `movies-query.ts` (`filterConds`, `moviePlan`, `queryMovies`, `countMovies`, `toItems`, `ITEM_COLUMNS`, `arrivalSql`, `releasedCond`) and `soon-sql.ts` (`soonCond`, `soonDateColumn`) | join `tc`; `soonCond` takes the country and `todayIn(country)`; `MovieItem.usTheatricalDate/homeReleaseDate` carry the viewer's country values (field names kept to avoid client churn; rename in S7 if wanted) |
| Services strip counts, genres, languages | `getFilterOptions` | services `EXISTS` and match counts restricted to `availability.country` + `tc.is_listed`; genres/languages `inScope` via `tc` |
| Where to watch (cards, movie page) | `loadGenresAndWhere` | `availability.country`, `watch_links.country`; TMDB fallback URL `…/watch?locale=<CC>` (`tmdbWatchUrl(id, country)`, `tmdbShowWatchUrl`) |
| Movie page, status line | `getMovieDetail`, `movie-status.ts`, `movie-detail.tsx`, `cards.tsx` | detail from `tc` (LEFT JOIN: no row = "Not streaming in Canada"); copy uses `COUNTRIES[c].short` |
| TV browse / detail / chips | `shows-query.ts` (`showNowCond`, `showSoonCond`, `onNetwork`, filters, `loadShowGenresAndWhere`, `SHOW_ARRIVAL`, `getShowDetail`) | same join with `media_type='tv'`; `SHOW_ARRIVAL = greatest(latest_season_air_date, tc.first_seen_available)` |
| Similar ("More like this") | `similarMovieIds`, `getSimilarShows`/`similarShowIds` | `is_listed` → `tc` |
| By-id loaders (lists, library, activity, series, person pages) | `getMoviesByIds`, `getShowsByIds` (`includeUnlisted` paths) | take `country` for `where` + labels; unlisted-in-country titles still show (they are on the user's own shelves/lists) with "Not streaming in Canada" |
| Search | `search-db.ts getKnownMovies`, `search.ts` (`statusOf`), `/api/search` | `tc` for status/services; **route response becomes `private`** and reads the country server-side (§6) |
| Smart lists (counts, "N new", covers, shared lists `/v/[id]`) | `smart-list-data.ts`, `view-actions`, `v/[id]` | viewer's country; ttl-cache key gains `country` (and the country's day) |
| "For you" carousel, Trending, Popular, Because you watched, Friends' picks | `home-sections-data.ts` → `queryMovies/queryShows({ ids })`, `similarMovieIds` | country passed through; `use cache` functions get `country` as an argument (§6) |
| Person pages "Watch tonight" | `tmdb-person-watch.ts` (cached `results.US`), `person-watch.ts` (`usStreamOffers`), `person-db.ts getStreamingShowIds`, `tmdb.discoverStreamingByPerson` (`watch_region`) | `(movieId, country)` cache key / `usStreamOffers` → `streamOffers(region, …)`; `getStreamingShowIds(country)` |
| Library / profile "On my services", "now streaming" tag | `activity.ts` (`loadGenresAndWhere`, `streamingCandidate`, `streamDate: home ?? soon`) | viewer's country; home/soon dates from `tc` |
| Hover preview | `movie-preview.ts`, `show-preview.ts`, routes | the public payload has no availability; certification becomes `certifications: { US, CA }` picked by the client, so the **public cached payload stays country-free** (§6) |
| Notifications "now streaming" / "arrives on my services" / "now in theaters" | `sync/watchlist.ts` (`notifyNowStreaming`, `notifyNowInTheaters`, `refreshWatchlistMovies`), `sync/tv-notify.ts` (`notifyOnYourServices`) | evaluated against the **recipient's** country (`user_settings.country`, NULL → default): `tc(country).is_available`, offers from `availability(country)`, theatrical date window from `tc(country)` (strict CA) |
| Departure alerts | `sync/departures.ts` (`notifyDepartures`, `title_departures`) | rows carry `country`; notifier filters `country = recipient's`; CA recipients get none in v1 (§8) |
| `user_titles.available_at_add` | `titles.ts knownMovie` | availability in the **user's** country at add time |
| Non-browsing consumers | `retention.ts` (`movieKept`/`showKept`), `collections.ts` (`uncheckedMovies`), `ondemand.ts`, `run.ts dueForRatings` / `relist` / `detailsDue`, `backfill.ts`, `links.ts` | keep reading `movies.is_listed/is_available` (any-country meaning), and `EXISTS`/aggregates over `title_country` for `in_theaters`, `upcoming_*`, `first_release_date`, `home_release_date` (ratings cadence uses the earliest home date across countries) |
| Links sync | `links.ts`, `streaming-availability.ts` | unchanged selection (US-listed new releases); optional CA free-riding in §8 |

Copy that says "US": `page-head.tsx` ("US theaters" → "theaters", "Announced US home dates only" → "Announced home dates only", so the static shell does not need the country), `filter-popovers.tsx` ("first US release" → "first release in {country}"), `movie-status.ts` / `show-status.ts` ("Not streaming in the US" → "…in {short}"), `show-detail.tsx` (air dates line), `credits`/`privacy` (data sources line).

## 6. How the country flows in, and caching

**Source of truth** (`getCountry()` in `src/lib/user-prefs.ts`, next to `getDefaults()`; call under `Suspense` after `connection()` like it): signed-in → `user_settings.country`; else cookie `matinee_country`; else `DEFAULT_COUNTRY`. Always validated with `parseCountry`; unknown values mean the default; a country that isn't `selectable` is treated as the default (so flipping `selectable` off is a safe kill switch), except when `COUNTRY_PREVIEW=1` is set in the environment (local dev or a Vercel preview pointed at prod, to review a country before launch). It is **not** a filter and **not** a `PREF_KEY`: it never appears in URLs, `defaults.ts` or smart-list specs (a smart list stores filters; its *results* depend on the viewer's country, like `services=mine`).
Server actions (`loadMoreMovies`, `loadMoreShows`, smart-list actions) re-read the country from the session/cookie on the server, never from the client's arguments.

**Cache audit** (`cacheComponents: true`: shells are prerendered, personalised content is under `Suspense` + `connection()`; `"use cache"` functions can't read cookies, so country must be an argument, which also makes it part of the cache key):

| Cached thing | Today | Change |
|---|---|---|
| `cachedPublicSections(page, wanted)` (`home-sections-cache.ts`, minutes) | key = page + filters | add `country` argument |
| `cachedSeedSimilarIds(media, seed, t)` (hours) | `similarMovieIds` filters `is_listed` | add `country` argument |
| `getMovieExtras(id)` (days; certification from `results.US`) | one per movie | return `certifications: Record<CountryCode,string>` for all synced countries (single cache entry per movie), page picks |
| `getShowExtras`, `tmdb-similar` (days) | no availability | none (certification for shows from `title_country`) |
| `tmdb-person-watch` (`results.US`, hours/days) | per movie id | add `country` argument |
| `getPreviewPublic(id)` / `getShowPreviewPublic(id)` + routes with `public, s-maxage=600` | year, runtime, genres, certification | country-free: certification as a map; **keep public** |
| `/api/search` (`public, s-maxage=300`) | `getKnownMovies` adds services/status | read country server-side, `cache-control: private, max-age=30` + `Vary: Cookie`; TMDB search itself is already `use cache` |
| smart-list counts `ttl-cache` (5 min, per instance) | key = user, list, filters, services, US day | add `country` + `todayIn(country)` |
| Any `unstable_cache`/route-handler cache | none besides the above | none |

A test fails the build if a function under `src/lib/*-query.ts` / `search-db.ts` / `activity.ts` / `home-sections-data.ts` reads `availability`, `showAvailability`, `watchLinks` or a `title_country` column without a `country` condition (static check on the Drizzle calls via a small AST/regex test over those files, plus behavioural tests with two countries on PGlite: render the same query as US and CA and assert disjoint results).

**Signed-out visitors**: cookie `matinee_country` (1 year, `SameSite=Lax`, JS-readable like `matinee_prefs`, value validated on every read). Set by a small control (§7) via a server action; when a visitor signs in with no profile country yet, the cookie is copied into `user_settings.country` (same pattern as `loadOrMigrateProfile`). **Default for a brand-new person**: `x-vercel-ip-country` ∈ selectable countries pre-selects the `/welcome` step (and the signed-out footer control shows it as a suggestion); nothing is persisted until they confirm. A signed-in profile always wins over a stale cookie.

## 7. UI

- **Settings → Browsing → "Country"** (its own section above Services, anchor `#country`, new component `country-field.tsx` + `setCountryAction` in its own file, so it does not collide with Reza's `browsing-form.tsx` changes): a two-option segmented control / select of `selectableCountries()`; **saves immediately** (it is not part of the form's Save button) and calls `router.refresh()`, because the Services options below depend on the country. Hidden while only one country is selectable.
- **Services picker** (`browsing-form.tsx` / `filter-popovers.tsx`): options from `getFilterOptions(db, undefined, "home", user, country)`, i.e. services that have titles in the chosen country, **plus any service already saved** (kept, shown, so nothing a user chose disappears; it just yields no results in a country that lacks it).
- **Visible hint**: a quiet footer line "Streaming in Canada · Change" (links to `/settings/browsing#country` when signed in, or a tiny cookie-setting control when signed out), shown only when ≥ 2 countries are selectable; the page-level copy uses the country name where it says "not streaming in …". JustWatch attribution stays exactly as is ("Streaming data provided by JustWatch" in the footer, `/credits` unchanged; its data-sources line gets "for the United States and Canada"). No attribution change for TMDB / MDBList / Streaming Availability.
- **Welcome flow** (`welcome-form.tsx`): one extra row "Where do you watch?" (US / Canada, pre-selected from the geo header) shown only when ≥ 2 countries are selectable.
- **Movie / show pages**: "Where to watch" lists the country's offers; a title with no offer there says "Not streaming in Canada" and still shows scores, cast and trailer. The TMDB fallback link opens `…/watch?locale=CA`.
- **Settings → Notifications**: departure alerts row shows a muted note when the user's country has no departure data ("Not available for Canada yet").

## 8. Direct links and departure alerts for Canada (the 1,000 calls/month budget)

**Start without them.**
- *Links*: CA service logos open TMDB's JustWatch-powered page `…/movie|tv/{id}/watch?locale=CA` (what TV logos and uncovered services already do; it lists every Canadian offer and carries the JustWatch attribution). `watch_links` gets the `country` column now so a US link can never be shown to a Canadian viewer. Optional cheap upgrade (no API calls): a small `SERVICE_SEARCH_URLS` table for ~10 services (`https://www.netflix.com/search?q=…`, `amazon.ca`, `disneyplus.com/search`, `crave.ca/en/search`, …); universal links open the app on a search, not the title page. ~½ day, only if the TMDB-page fallback feels too far from "open in app".
- *Direct links later, almost free*: the per-movie lookup is 1 call whether or not the response includes more countries. If a real call confirms that omitting `country` returns all countries, `getMovieLinks` stores `ca` options too (`watch_links.country='CA'`), so CA links accumulate **with the lookups we already do** (new releases + 90-day refresh): zero extra calls, full coverage after ~3 months. A dedicated CA catalog sweep (20 titles/call, needs `country=ca`) would cost a separate budget of ~700 calls for the ~1,200 listed 2025+ titles: **not recommended** within a 1,000-call month shared with the US links and departures.
- *Departure alerts*: **none for CA in v1.** The `changes` feed needs `country=ca`, one sweep ≈ 8 pages every 3 days ≈ 80 calls/month (the same as today's US share). Adding it halves what links keep (reserve `50 + (80 − used)` → `50 + (160 − used)`) and, with 8 users, nobody in Canada may be waiting yet. Cost to add: `country` already exists on `title_departures`; `runDeparturesSync` loops `countries with ≥ 1 user who has waiting titles` (a sweep per such country, same "nobody waiting → no call" rule), `DEPARTURE_CATALOGS` gets the CA catalog ids (`netflix`, `prime`, `disney`, `apple`, `paramount`, `crave`, `tubi`…), `monthlyCalls` 80 → 160 only when a CA user needs it. Until then the notifier filters `country = recipient's` so a CA user never gets a US-date alert.
- The links/departures steps keep working off the **US** listed set (`title_country(US)`), so a CA-only title gets no Streaming Availability lookups.

## 9. Phasing (each step ships on its own, behind `selectable: false` until S5)

| Step | Ships | Tests |
|---|---|---|
| **S0** | `src/lib/countries.ts` (+ `parseCountry`, `todayIn`), no behaviour change | unit tests: parsing, allow-list, tz |
| **S1: schema + dual-write** | Migration A applied to prod first; `schema.ts`; `syncMovie`/`syncShow`/theaters/upcoming/relist write old columns **and** `title_country(US)`; country on availability rows; `verify-country.ts` | migration test on PGlite (backfill parity from a seeded old-shape DB), `sync.test.ts`/`tv.test.ts` extended: both representations equal after each sync; prod parity run (read-only) |
| **S2: reads from `title_country` (US only)** | the §5 readers rewritten to joins; every reader takes a required `country`; copy de-US-ified; non-browsing consumers on any-country semantics | the existing `movies-query`, `shows-query`, `theaters-query`, `released-query`, `soon-query`, `smart-list-data`, `search`, `activity`, `home-sections-data` suites must pass with their expectations **unchanged**, only `country: "US"` added to the calls (golden), plus new two-country fixtures (US title, CA-only title, both) asserting disjoint pages, counts, services strip, chips, `soonCond`, per-country "today"; the no-unscoped-read static test; `EXPLAIN` of the 4 hot queries against prod (read-only) to confirm index use |
| **S3: country setting** | `user_settings.country`, `getCountry()`, cookie action, Settings section, welcome row, footer hint, cache-key changes (§6), `/api/search` private | settings tests (`settings-pages.test.tsx`, action tests incl. rate limit bucket and validation), cache-key tests (same call, two countries → two results), preview payload country-free test |
| **S4: Canada data (`sync: true`, not selectable)** | per-country helpers, CA providers, discovery passes, per-country theaters/upcoming/backfill, TV passes, bootstrap script + `country_ready`, per-country `tracking_started`, notification gating | pure-logic tests with fixtures from a real CA payload (John Wick 4: CA availability, one `14A` date), date-fallback table tests (§4.2), discovery param tests (`watch_region=CA`, no `region`), bootstrap resume test, "no first_seen during bootstrap" test, run-time guard (passes list size). Prod: run the bootstrap, then check counts against §1/§3.2 (CA listed ≈ 13–14k movies, ≈ 6.2k shows; DB ≈ 115 MB) |
| **S5: enable Canada** | `selectable: true`; notifications per recipient country; copy review; `/credits` line | notification tests with a CA recipient (now streaming on a CA service only; US-only title doesn't notify; departures filtered) |
| **S6: polish** | certification per country; optional CA direct-link free-riding (after the one verifying call) and service search URLs; featured Canadian services (Crave …) in `SERVICES` | unit tests; screenshot check of CA pages |
| **S7: cleanup (≥ 2 weeks after S5)** | stop dual-write, drop old columns/indexes/defaults | migration test; verify script retired |

PLAN.md gets updated in the same commits as the code (the project's rule): Data sources, Streaming services, Release dates, Database, Daily job steps 5–9, TV, Settings, Hover preview, Licensing tables.

## 10. Risks

| Risk | Mitigation |
|---|---|
| **A browse query forgets the country** and shows CA-only titles to US users, or the other way round | required `country` parameter (type error), static "unscoped read" test, golden US suite, two-country fixtures |
| **A cached response is served to the wrong country** (`use cache`, ttl-cache, public routes) | §6 audit: country as an argument/key everywhere it matters, public payloads kept country-free, `/api/search` private; test per cached function |
| **PK swap on `availability`** locks the table briefly | run in a quiet window, check `gh run list` first; ~10 MB index; app is read-only for those seconds at worst |
| **Old code vs new data during rollout** | order: migration (additive) → dual-write code → read switch → CA data. CA rows only appear after readers are country-aware; rollback of any step is a redeploy because old columns stay current until S7 |
| **Sparse TMDB dates for Canada** | fallback only for anchors (never for upcoming / in-theaters); thin CA Theaters / Coming soon is expected and surfaced as open question 1; revisit with real numbers after S4 |
| **"First seen today" flood on launch** | §4.4 (NULL first-seen during bootstrap, per-country tracking start, notifications gated on `country_ready`) |
| **Reza's parallel work** (Settings → Browsing, filters, sorts, `movies-query`/`shows-query`, next migration number) | start S2/S3 only after he pushes; our Settings control is a separate component/action; regenerate our migration after rebasing so numbers don't collide |
| **Free-tier DB (500 MB)** | ≈ +30–35 MB per country (§3.2); a third country is fine, a fifth would be a conversation; rows are only written when relevant |
| **Time zones**: Canada spans zones; `todayUS()` is America/New_York | `tz` per country (Toronto = Eastern, identical for now); dates are date-only; revisit only if a Pacific-only country is added |
| **TV episode dates are not per country** | accepted and worded in the UI; no per-country episode data exists in TMDB |
| **`title_country` has no FK** (one table for two media types) | explicit orphan sweep in retention + a test; the option to split into `movie_country` / `show_country` with cascading FKs stays open if the sweep ever proves fragile |
| **Streaming Availability quota** | v1 adds no calls; CA links free-ride on existing lookups; CA departures are a separate, optional +80 calls/month |
| **Bootstrap load** (26k TMDB calls, Neon writes) | resumable, own job, throttled at 20 req/s; reads continue normally (writes are small upserts) |

## 11. Appendix: adding a third country (e.g. GB)

1. `COUNTRIES.GB = { …, sync: true, selectable: false }`.
2. `pnpm sync:country-bootstrap GB`; look at counts (`title_country` rows, listed, DB size).
3. Check `SERVICES` for local services worth a nice name / featured flag (unmapped providers already get a slug).
4. Check certification display and any `locale` URL; add `tz`.
5. `selectable: true`.
No schema change, no query change.

## 12. Open questions for the owner

1. **Dates for Canada when TMDB has none.** TMDB's Canadian theatrical/upcoming data is ~4–6× thinner than the US's (103 vs 423 now playing; 95 vs 569 upcoming). Options: **(a, recommended)** strict for *In Theaters / Coming soon / "now in theaters" alerts* (only real Canadian dates; shorter pages), but fall back to the US date for the *release anchor and home date* (so a US film on Crave keeps its real home date and year); **(b)** also treat a wide US release with no Canadian entry as "in theaters in Canada" (fuller pages, but we'd be guessing Canadian dates); **(c)** strict everywhere.
2. **How a visitor gets their country.** Recommended: default **US**; a per-account setting (Settings → Browsing → Country); a `matinee_country` cookie for signed-out visitors set from a small footer control; and **geo-IP (`x-vercel-ip-country`) only to pre-select** the choice on `/welcome` and in that footer control, never silently applied. Alternative: no geo suggestion at all (simplest), or auto-apply geo for signed-out visitors (surprising for travellers, VPN users like you).
3. **Rollout.** Recommended: sync Canada first (`sync: true`, not selectable), you review counts and pages locally with `COUNTRY_PREVIEW=1` (§6), then make it selectable for everyone at once in S5 (8 accounts today). Alternative: keep it private to your account for a week via an allow-list.
