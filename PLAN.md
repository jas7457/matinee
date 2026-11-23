# Matinee: Plan

A personal site for me and friends: **new movies you can watch at home tonight**, with real ratings.
It starts with a "Home" page; a "Theaters" page comes later.

## Goals (Home page)

- Only movies available **right now** in the US: streaming, free, rent or buy. Nothing upcoming, nothing only in theaters.
- Only **new** movies: released in the US on or after **Jan 1, 2025** (was 2026; widened Nov 2026). A 2011 movie that was just added to Netflix never shows up.
- **Sort by**: Newest (home release date, the default), Theatrical date, Tomatometer, Popcornmeter, IMDb rating, Title A–Z. Endless scroll for the first 3 pages, then a "Load more" button (so the footer credits are reachable).
- Shows both **US theatrical date** and **home release date**.
- Filters: **services** (Netflix, Max, …), **how you watch** (subscription / free / rent / buy), **genres**, **min Tomatometer**, **min Popcornmeter**, **min IMDb**.
- Scores on each movie: RT critics, RT audience, IMDb, plus Metacritic / Letterboxd where available, **each with its review/vote count** (e.g. "100% · 3 reviews").
- **Minimum review counts** you set yourself, right on the main page (see "Review-count thresholds").
- **Accounts (optional)**: sign in with Google or Apple to keep a **watchlist**, get an in-app notification when a saved movie starts streaming, and keep your services / language / minimums as your defaults (see "Accounts, watchlist & notifications"). Everything still works signed out.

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
| **Streaming Availability API** (Movie of the Night, v4) | Direct links to a movie's page on each service (Netflix, Prime, Hulu, Disney+, HBO Max, Apple TV, Peacock, Paramount+, Tubi, …), so the service logos are clickable | **1,000 calls per month** (hard limit) | 1 call per movie, or 20 movies per call when paging a service's catalog. Quota is read from the `x-quota-*` response headers. Must credit "Streaming Availability API by Movie of the Night" (footer). Covers fewer services than TMDB (no Fandango, Google Play, YouTube, Plex…); those logos link to TMDB's JustWatch page instead |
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
- **movies**: TMDB id, IMDb id, title, year, poster, runtime, `us_theatrical_date`, `us_digital_date`, `us_physical_date`, `first_seen_available`, `home_release_date` (computed), `is_available`, timestamps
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
4. Stays well under 1,000 MDBList calls/day. The first fill (likely a few hundred to ~1,500 movies for 2026) may take 1–2 days, newest first. It can also be run once from a laptop.

5. **Watchlist** (`src/sync/watchlist.ts`, inside every `runSync` call): re-check saved movies that aren't streaming yet and create the `now_streaming` notifications (see "Accounts, watchlist & notifications").

6. **Direct watch links** (`src/sync/links.ts`, a step at the end of the sync; also `pnpm sync:links`). Spends a *daily allowance* of the monthly quota: `floor((granted − used − 50 reserve) / days until reset)`, capped at 150/day, stops on HTTP 429.
   - **Bulk pass (at most weekly):** pages through the big subscription catalogs (Netflix, Prime, Hulu, Disney+, HBO Max, Apple TV, Peacock, Paramount+, Starz, AMC+, MUBI, Criterion; movies from 2026) at 20 movies per call and stores links for every movie we know. Each response lists all the movie's services, so one pass also fills Tubi, rent/buy links, etc.
   - **Per-movie lookups** (1 call each): listed movies with no links yet (newest home release first), then movies where TMDB lists a service we have no link for (retry every 14 days), then a refresh of everything every 30 days.
   - Their service ids and add-on channels ("HBO Max" inside Prime) are mapped onto our service keys in `src/lib/watch-links.ts`. In the UI each logo links to the matching offer type's link, else any link for that service, else TMDB's watch page.

The daily job runs on **GitHub Actions** (`.github/workflows/sync.yml`, 09:00 UTC, plus a manual "Run workflow" button): it applies migrations, then runs `pnpm sync` to completion (no 60s limit). Secrets are repo secrets: DATABASE_URL, TMDB_READ_TOKEN, MDBLIST_API_KEY, STREAMING_AVAILABILITY_API_KEY. The `/api/cron/*` routes remain for manual, time-boxed runs (protected by CRON_SECRET); Vercel crons are off.

## Pages

- **`/` Home**: the list, with filters and sorting. The URL carries only the filters you changed on the page (so you can share a link); **your defaults** (services, language, review-count minimums) come from your profile (signed in) or the browser cookie (signed out) and are never written into the URL. "Reset" returns to your defaults; "Save as default" makes the page's current services / language / minimums your defaults.
  - **Sort options**: Newest (home release ↓, default) · Theatrical date ↓ · Tomatometer ↓ · Popcornmeter ↓ · IMDb ↓ · Title A–Z (ignores a leading "The", "A" or "An"). When sorting by a score, movies without that score go to the bottom; ties are broken by newest.
  - **Genre filter**: pick one or more genres; a movie matches if it has **any** of them (e.g. Horror or Thriller).
- **`/movie/[id]`**: details, all scores, where to watch (direct links), cast, more like this, release timeline, links out.
- **`/person/[id]`** (next): photo, bio, birthday/birthplace, known for; "Watch tonight" (their movies in our list, as normal cards); full filmography (TMDB `/person/{id}?append_to_response=movie_credits,external_ids`, cached a day). Cast, director and writers link here.
- **Search** (next): type-ahead in the header (movies + people via TMDB `/search/multi`, through our own server route so the key stays private; debounced, cached). Each result shows whether you can watch it tonight (in our list → services), it's in theaters, or it isn't out yet. Enter opens a full results page `/search?q=`. Movies not in our list open TMDB-backed details or link out.
- **Not found**: a proper 404 page in the site's design (also for unknown movie/person ids).
- **`/theaters`**: later. TMDB "now playing", same ratings. No showtimes (no good free source).
- **`/sign-in`, `/watchlist`, `/settings`, `/notifications`**: accounts, see below.
- Skipped: About page (credits stay in the footer), per-service/genre pages (filters + shareable URLs cover them).

## Review-count thresholds

MDBList gives a count with every score (confirmed in its API: e.g. Jaws `tomatoes` 97% from 102 reviews).

- A small bar on the Home page: **Min critic reviews** (RT), **Min audience ratings** (RT), **Min IMDb votes**. Starting values are guesses to tune: 20 / 500 / 1,000. Your own values are your defaults (profile / cookie, see "Defaults vs. URL"); changing them on the page only affects that URL until you "Save as default".
- A score **below its threshold is shown faded with its count** ("100% · 1 review") and is **treated as "no score"** by score filters and score sorting. So sorting by Tomatometer won't put a 1-review 100% at the top, but the movie still appears in the normal list.

## Accounts, watchlist & notifications

**Sign-in**: [Better Auth](https://www.better-auth.com) (the Auth.js team's recommendation for new projects) with the Drizzle adapter on our Postgres. **Google and Apple only**, no passwords, no allowlist. Route `src/app/api/auth/[...all]/route.ts`; server config `src/lib/auth.ts`; sessions are read in server components with `getSessionUser()` (`src/lib/session.ts`). Without `BETTER_AUTH_SECRET` and at least one provider's keys, accounts are off (no button, no session lookups, nothing breaks). Setup: `docs/oauth-setup.md`. Apple's client secret is a JWT we sign from the `.p8` key at runtime (no 6-month renewal).

**Tables** (migration `0006`, additive): Better Auth's `user`, `session`, `account`, `verification`; and ours, all `ON DELETE CASCADE` from `user`:
- `user_settings`: user_id, `services text[]`, `languages text[]` (NULL = built-in English, empty = any), `min_critics` / `min_audience` / `min_votes` (NULL = built-in), plus social-ready `handle` (unique) and `watchlist_visibility` (`private` | `friends` | `public`, always private for now), `updated_at`. The display name is `user.name`.
- `watchlist`: (user_id, tmdb_id) primary key, `added_at`, `available_at_add`, `notified_at`. `tmdb_id` is **any TMDB movie id** (no foreign key to `movies`): saving a movie we don't know yet fetches it with the sync's `syncMovie`, which stores a normal `movies` row (`is_listed = false` when it isn't in our list). That row is what the watchlist page shows and what the daily sync re-checks. Removing deletes the row.
- `notifications`: id, user_id, `type` (`now_streaming`), `tmdb_id`, `payload` jsonb (title, poster, service names), `created_at`, `read_at`; unique (user, type, movie) so reruns never double-notify.

**Defaults vs. URL** (`src/lib/defaults.ts`, resolved on the server by `getDefaults()` in `src/lib/user-prefs.ts`): effective filters = built-ins < my defaults < the URL. My defaults = the profile if it has anything, else the `matinee_prefs` cookie. The first time a signed-in user has no profile but has cookie prefs, the cookie is copied into the profile. Changing a filter on the page writes only that change into the URL (and removes it again if it equals the default; "no services" under default services is an explicit `?services=`); defaults never leak into query params. Settings edits the profile; "Save as default" on the home page saves the page's pref filters to the profile (signed in) or the cookie (signed out).

**Notifications** (`src/sync/watchlist.ts`, a step of every `runSync` call, so part of the daily GitHub Actions job): (1) every saved movie that isn't available yet and wasn't checked in the last ~20 h is re-fetched from TMDB (respecting the run's deadline); (2) every saved movie that is now available, wasn't when the user saved it (`available_at_add = false`) and hasn't been announced gets one `now_streaming` notification per user, and `watchlist.notified_at` is set. In the app: a bell with the unread count in the header (a dot on the avatar on phones), `/notifications` (opening it marks everything read).

**UI**: header "Sign in" / avatar menu (Notifications, Watchlist, Settings, Sign out); `/sign-in` with the brand-guideline buttons; a bookmark on poster and rail cards (desktop hover only, like the trailer ▶) and next to "Watch trailer" on the movie page (optimistic; signed out → sign-in, then back); `/watchlist` (newest saved first, "Added Nov 20", a "Now streaming" badge for ones that became available since); `/settings` (display name, services with search, languages, review-count minimums, delete account).

**Later**: *social*: friends and seeing friends' watchlists (`handle` and `watchlist_visibility` are already in the schema; a `friendships` table is the missing piece). *Push / email*: `notifications` is the outbox; a sender job reads rows not yet delivered on a channel and records that in a `notification_deliveries` table, plus a `push_subscriptions` table (Web Push) and the user's email (Apple relay addresses need the domain registered, see `docs/oauth-setup.md`). The Search and Theaters pages will add not-yet-streaming movies to the same watchlist.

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
7. Later: movie detail page, Theaters page
8. Accounts: sign-in, watchlist, notifications, settings (done); social + push later
