/** Everything tunable about the sync lives here. */
export const SYNC_CONFIG = {
  /** A movie's earliest US release (theatrical/digital/physical) must be on or after this date. */
  releaseCutoff: "2025-01-01" as string,

  /** Buy-only offers within this many days of the US theatrical release are treated as pre-orders. */
  preorderWindowDays: 30,

  /** Junk filter (see PLAN.md). */
  junk: {
    minRuntime: 60,
    /** TMDB reports runtime 0/null for some new movies; don't hide those for it. */
    allowUnknownRuntime: true,
    minTmdbVotes: 10,
    minImdbVotes: 500,
  },

  /** Ratings refresh interval by age of the home release (days since → days until refresh). */
  refresh: [
    { maxAgeDays: 30, everyDays: 2 },
    { maxAgeDays: 90, everyDays: 7 },
  ],
  refreshDefaultDays: 30,

  /** Stop a run after this long (Vercel function limit is higher; leave headroom). */
  runBudgetMs: 50_000,
  /** Share of the budget details may use before ratings get their turn. */
  detailsBudgetShare: 0.65,
  detailsConcurrency: 8,
  /** The theaters step may use the run up to this share of the budget (it runs after details, before ratings). */
  theatersBudgetShare: 0.85,
  /** Don't start a new discovery cycle sooner than this after the last one began. */
  minCycleGapMs: 6 * 3_600_000,
  /** An unfinished cycle older than this is abandoned and discovery restarts. */
  maxCycleAgeMs: 3 * 86_400_000,

  /** Never exceed this many MDBList requests per UTC day (hard limit is 1,000). */
  mdblistDailyCap: 950,
  mdblistBatchSize: 100,

  /** Direct watch links (Streaming Availability API, free plan = 1,000 calls per month). See src/sync/links.ts. */
  links: {
    /** Never plan to use the last this-many calls of the month. */
    reserve: 50,
    /** Never spend more than this many calls in one day, however much is left. */
    cap: 150,
    /**
     * Calls per day to keep for the steady state (new movies, service gaps) while a backlog is being cleared: the backlog
     * may use the rest of the month's quota early (up to `cap`/day) instead of an even spread.
     */
    steadyPerDay: 10,
    /**
     * Catalog sweep (20 movies per call, each with ALL its services) for a backlog of listed movies with no links.
     * Runs while at least `sweepMinBacklog` movies of one release year have none; takes at most `sweepShare` of a run's
     * calls (the rest goes to per-movie lookups, newest first); a year's sweep stops when the last 3 pages found fewer than
     * `sweepMinPageYield` new movies per page on average (a page costs 1 call, a lookup 1 call per movie: break-even is 1), and is not repeated for
     * `sweepRetryDays`.
     */
    sweepMinBacklog: 30,
    sweepShare: 0.7,
    sweepMinPageYield: 1.5,
    sweepRetryDays: 60,
    sweepMaxPages: 150,
    /** Pages without a single new movie before a sweep gives up (the covered top of the list is skipped through). */
    sweepWarmupPages: 12,
    /** Newest releases first (stable cursors; matches the lookup priority). */
    sweepOrderBy: "release_date",
    /** The API's `catalogs` (service ids; no suffix = every offer type, so rent/buy links come along). */
    sweepCatalogs: [
      "netflix", "prime", "hulu", "disney", "hbo", "apple", "peacock", "paramount", "starz", "amc", "mubi", "criterion",
      "tubi", "plutotv", "roku",
    ],
    /** Re-fetch a movie's links this rarely (days): links hardly ever change for a service. New services are caught by the gap check. */
    refreshDays: 90,
    /** A lookup that found nothing (movie unknown to the API, or no US offers yet) is repeated after this many days. */
    emptyRecheckDays: 21,
    /** Re-ask about a movie where TMDB lists a service we have no link for, at most this often (days), for movies released in the last `gapRecentDays`. */
    gapRetryDays: 30,
    gapRecentDays: 180,
    concurrency: 4,
  },

  /**
   * "In theaters" (src/sync/theaters.ts). A movie counts when TMDB lists it for the US this run (now playing, or a US
   * theatrical/limited release in the discover window) and passes the checks below.
   */
  theaters: {
    /** Now-playing movies: US theatrical date at most this many days ago. */
    windowDays: 75,
    /** Movies found only by discover (not in now playing): must have opened within this many days (they may have left already). */
    discoverOnlyDays: 30,
    /** Discover looks back this far. */
    discoverWindowDays: 60,
    /** Max pages read per list (20 movies each). Discover is sorted by popularity, so the tail is the junk. */
    maxPages: 15,
    /** Light junk filter: enough TMDB votes OR enough popularity. */
    minTmdbVotes: 10,
    minPopularity: 10,
    minRuntime: 60,
    /** Collect candidates again at most this often (ms). */
    recheckGapMs: 12 * 3_600_000,
    /** Skip re-fetching a movie's details when the main sync fetched them this recently (ms). */
    freshDetailsMs: 12 * 3_600_000,
    /** Ratings refresh while in theaters (RT scores move fast in release weeks). */
    ratingsEveryDays: 2,
  },

  /**
   * "Coming soon" (src/sync/upcoming.ts, rules in src/sync/upcoming-logic.ts). TMDB for the dates; upcoming movies join the MDBList
   * ratings queue (early scores), and no Streaming Availability calls.
   */
  upcoming: {
    /** A US theatrical date this far ahead counts (discover reads the same window). */
    theatricalWindowDays: 365,
    /** An announced US digital date this far ahead counts. */
    homeWindowDays: 180,
    /** Max discover pages (20 movies each) per list; sorted by popularity, so the tail is junk. */
    maxPages: 8,
    /** Stop paging a list once a page's most popular movie is below this (the rest is even less popular). */
    stopBelowPopularity: 1.5,
    /** Notable enough: popularity, or TMDB votes, or (a US certification / a service premiere) plus a lower popularity. */
    minPopularity: 3,
    minPopularityWithSignal: 1.5,
    minTmdbVotes: 10,
    minRuntime: 60,
    /** Collect candidates again at most this often (ms). */
    recheckGapMs: 12 * 3_600_000,
    /** Skip re-fetching a movie's details when they were fetched this recently (ms). */
    freshDetailsMs: 6 * 3_600_000,
    /** The upcoming step may use the run up to this share of the budget. */
    budgetShare: 0.9,
    /**
     * Ratings refresh for upcoming movies (festival / press screenings give early scores that appear and move before release).
     * ~140 movies = 2 MDBList calls per refresh (100 ids per call), so this is cheap.
     */
    ratingsEveryDays: 3,
  },

  /** Discover passes: release types × monetization groups. */
  discover: {
    releaseTypes: ["2|3", "4", "5"],
    monetization: ["flatrate|free|ads", "rent|buy"],
    maxPages: 500,
  },
} as const;
