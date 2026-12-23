/** Everything tunable about the sync lives here. */
export const SYNC_CONFIG = {
  /**
   * "New releases": the date the daily discovery, Coming soon, in-theaters and direct-links logic work from. A movie's earliest
   * US release (theatrical/digital/physical) on or after this date is a new release (the default "Released" filter, 2025 and later).
   */
  releaseCutoff: "2025-01-01" as string,

  /**
   * The catalog floor: a movie is LISTED when its earliest US release is on or after this date (and it clears its era's notability
   * bar below). Everything older than `releaseCutoff` is the "back catalog" the Released filter opens up (backfill, see src/sync/backfill.ts).
   */
  listFrom: "2000-01-01" as string,

  /**
   * Notability by the YEAR of a movie's earliest US release (first match wins, newest first): TMDB votes OR IMDb votes, and how
   * often its TMDB details (availability) are re-checked. Older eras need more votes so obscure tails stay out of the (free-tier)
   * database, and are re-checked less often (availability of an old film changes rarely).
   */
  eras: [
    { fromYear: 2025, minTmdbVotes: 10, minImdbVotes: 500, detailsEveryDays: 1 },
    { fromYear: 2020, minTmdbVotes: 50, minImdbVotes: 2500, detailsEveryDays: 3 },
    { fromYear: 2000, minTmdbVotes: 100, minImdbVotes: 5000, detailsEveryDays: 7 },
  ] as readonly { fromYear: number; minTmdbVotes: number; minImdbVotes: number; detailsEveryDays: number }[],

  /**
   * Back catalog backfill (src/sync/backfill.ts): TMDB discover year by year (newest year first), resumable, only unknown / stale
   * movies are fetched. Runs after the new-release work in every sync, with its own time and MDBList budgets.
   */
  backfill: {
    /** First and last year discovered (the last is the year before `releaseCutoff`: the main discover covers newer ones). */
    fromYear: 2000,
    /** Max discover pages (20 movies each) per year; popularity-sorted, so the tail is the least notable. */
    maxPagesPerYear: 60,
    /** The step may use the run up to this share of the budget. */
    budgetShare: 0.8,
    /** Re-scan every year this often once finished (picks up movies that became notable / newly available). */
    rescanEveryDays: 14,
    /** Don't re-fetch a known movie's details when they are this fresh (days); the tiered main refresh keeps listed ones current. */
    freshDetailsDays: 3,
    /** MDBList calls per UTC day the back catalog may use for its first scores (the new releases always go first and have the rest). */
    mdblistDailyCap: 300,
  },

  /**
   * A "first seen on a service" date only stands in for a home release date when the movie was first seen within this many days of
   * its first US release. A backfilled 2010 film first seen today is not "new at home"; its home date stays its real (old) one.
   */
  firstSeenTrustDays: 365,

  /**
   * A digital / physical date more than this many days after the movie's first US release is not its first time at home: TMDB lists
   * each streaming arrival of an old film as a digital date (Jurassic World, 2015, "digital" 2026-11-01). Such a date is ignored for the
   * home release date (the theatrical date stands in), so an old film never reads as new at home. New releases are far inside it.
   */
  homeDateMaxGapDays: 1095,

  /** Buy-only offers within this many days of the US theatrical release are treated as pre-orders. */
  preorderWindowDays: 30,

  /** Junk filter (see PLAN.md). */
  junk: {
    minRuntime: 60,
    /** TMDB reports runtime 0/null for some new movies; don't hide those for it. */
    allowUnknownRuntime: true,
    // Vote minimums depend on the movie's era: see `eras`.
  },

  /** Ratings refresh interval by age of the home release (days since → days until refresh). */
  refresh: [
    { maxAgeDays: 30, everyDays: 2 },
    { maxAgeDays: 90, everyDays: 7 },
    // Back catalog: scores of an older film barely move (monthly up to 5 years, then every 90 days).
    { maxAgeDays: 1826, everyDays: 30 },
  ],
  refreshDefaultDays: 90,

  /**
   * A LISTED title whose Tomatometer is still blank after a fetch is probably MDBList lagging (or a real gap): it is asked again
   * sooner than its age tier (90 days for an old film), when it came out within `recentDays` or has at least `minMetacriticCount`
   * Metacritic reviews (critics have reviewed it, so RT has a score somewhere). It backs off with every blank answer in a row:
   * `backoffDays[n - 1]` after the n-th (14, then 28, then 56 days), then the normal tier. Movies and shows.
   */
  rtBlankRetry: { backoffDays: [14, 28, 56], recentDays: 730, minMetacriticCount: 10 },

  /**
   * One-off recovery (src/sync/run.ts `rtRecovery`, src/sync/tv.ts): MDBList returned blank Rotten Tomatoes values during the bulk fetch
   * of Nov 23–24, 2026, so listed titles whose Tomatometer is blank and that were fetched before `fetchedBefore` are asked again,
   * most IMDb-voted first. A fetch moves `fetched_at` past the date, so the queue empties by itself (resumable, nothing to reset).
   * Each pass has its own daily allowance counted in the shared `mdblist_usage` (the regular passes always go first). Once its queue
   * is seen empty it is flagged done (`rt_recovery_done` / `rt_recovery_tv_done` in sync_state) and later syncs skip it.
   */
  rtRecovery: { fetchedBefore: "2026-11-30", movieDailyCap: 300, tvDailyCap: 100 },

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
   * Streaming departure alerts (src/sync/departures.ts): the Streaming Availability API's `changes` feed (expiring titles) shares the links
   * quota (1,000 calls per month), so the sweep has its own small monthly budget and the links step leaves it alone (see `departuresReserve`).
   */
  departures: {
    /** Calls per UTC month reserved for the sweep: links never plans to use them (its own reserve grows by what is still unspent of this). */
    monthlyCalls: 80,
    /** Sweep at most this often (days). A run slightly earlier than the schedule still counts (`slackHours`), so a drifting cron doesn't skip a whole interval. */
    everyDays: 3,
    slackHours: 12,
    /** Max pages (25 changes each) per sweep, shared by the passes (paid movies, paid series, free movies, free series; each later pass keeps at least one). */
    maxPages: 8,
    /** The window read: from `fromDays` to `toDays` days ahead (the API caps the future at 31). Covers the notice point with margin. */
    fromDays: 1,
    toDays: 12,
    /** A departure alert is sent this many days before (fixed, not configurable per user). Anything leaving sooner than this is announced at once. */
    noticeDays: 7,
    /** Ignore dates further out than this (Tubi uses a year-2100 "never" sentinel). */
    maxFutureDays: 366,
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
    /** Light junk filter: enough TMDB votes OR enough popularity OR enough IMDb votes (the newest era's bar in `eras`). */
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
    /**
     * Release-day gap: a movie whose announced date is today or already past, but which hasn't "arrived" yet (At Home: not on a US
     * service; In Theaters: not flagged in theaters), stays in Coming soon ("Out today") for up to this many days.
     */
    arrivalGraceDays: 7,
    /**
     * Notable enough: popularity, or TMDB votes, or IMDb votes (the same bar as the newest release era in `eras`), or
     * (a US certification / a service premiere) plus a lower popularity.
     */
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
     * Arrival refresh (`runArrivalRefresh`, first thing in every `runSync` call): a title whose announced home date has come (from `aheadDays`
     * before it until the grace period is over) and that hasn't arrived yet (not on a service, or not on the announced one) is re-read from
     * TMDB (details + watch providers, every synced country at once) on EVERY sync run, not on the 12-hour collection rhythm: offers appear
     * hours after the date and the title must move from Coming soon to Now as soon as they do. At most `maxPerRun` titles (soonest date
     * first, then most popular); one that was read less than `freshMs` ago is skipped (the second `runSync` call of the same job).
     */
    arrival: { aheadDays: 1, maxPerRun: 300, freshMs: 2 * 3_600_000, budgetShare: 0.5 },
    /**
     * Ratings refresh for upcoming movies (festival / press screenings give early scores that appear and move before release).
     * ~140 movies = 2 MDBList calls per refresh (100 ids per call), so this is cheap.
     */
    ratingsEveryDays: 3,
  },

  /**
   * TV shows (src/sync/tv.ts, rules in src/sync/tv-logic.ts). A separate catalog from movies: shows available on a US service (TMDB
   * watch providers: flatrate / free / ads / rent / buy) whose first air date is on or after `listFrom` OR that had a season air since
   * then (long-running shows count). Streaming Availability is NOT used for TV (its 1,000 calls/month are reserved for movies);
   * TV logos link to TMDB's watch page.
   */
  tv: {
    listFrom: "2000-01-01" as string,
    /**
     * Notability by the YEAR a show first aired (first match wins, newest first; shows that started before 2000 and still aired
     * after it use the last entry): TMDB votes OR IMDb votes (from MDBList), or, for the newest era only, popularity (a brand-new
     * show hasn't collected votes yet). Older eras need more votes so the obscure tail stays out of the free-tier database.
     */
    eras: [
      { fromYear: 2024, minTmdbVotes: 10, minImdbVotes: 500, minPopularity: 15 as number | null },
      { fromYear: 2018, minTmdbVotes: 40, minImdbVotes: 2500, minPopularity: null },
      { fromYear: 2010, minTmdbVotes: 75, minImdbVotes: 5000, minPopularity: null },
      { fromYear: 2000, minTmdbVotes: 100, minImdbVotes: 7500, minPopularity: null },
      { fromYear: 1900, minTmdbVotes: 150, minImdbVotes: 10000, minPopularity: null },
    ] as readonly { fromYear: number; minTmdbVotes: number; minImdbVotes: number; minPopularity: number | null }[],
    /** TMDB TV genres skipped by default: News (10763), Talk (10767), Soap (10766). Keep Reality, Kids, Animation, Documentary. */
    excludedGenres: [10763, 10767, 10766] as readonly number[],
    /** Discover: a cycle reads every first-air year (newest first) + older long-running shows + recent + upcoming premieres. */
    discover: {
      monetization: "flatrate|free|ads|rent|buy",
      /** Max discover pages (20 shows each) per pass; sorted by votes (popularity for the recent / upcoming passes), so the tail is the least notable. */
      maxPages: 60,
      /** Recent premieres: first aired within this many days, most popular first (new shows have few votes yet). */
      recentDays: 150,
      recentMaxPages: 6,
      /** Announced series premieres: first air date up to this many days ahead (also the Coming soon window), most popular first. */
      upcomingDays: 365,
      upcomingMaxPages: 10,
      /** Stop an upcoming / recent pass once a page's most popular show is below this (the rest is even less popular). */
      stopBelowPopularity: 2,
    },
    /** A show that isn't on a service yet (series premiere / next season ahead) is notable when it is at least this popular. */
    upcomingMinPopularity: 5,
    /** Coming soon looks this many days ahead. */
    soonWindowDays: 365,
    /** A premiere whose day has come but that isn't on a service yet stays in Coming soon ("Out today") for up to this many days. */
    arrivalGraceDays: 7,
    /** "New this week": the latest season premiered within this many days. */
    newDays: 7,
    /** Details / availability re-check interval (days) by tier, see `refreshTier` in tv-logic.ts. */
    detailsEveryDays: { airing: 1, returning: 3, ended: 7 },
    /** A show whose latest season premiered this recently (or whose next episode is this close) is "airing": the daily tier. */
    airingDays: 90,
    /** Discover again at most this often (ms); between cycles the run only works the details queue / ratings. */
    recheckGapMs: 12 * 3_600_000,
    /** Don't re-fetch an untracked show's details when they are this fresh (days). */
    freshDetailsDays: 3,
    detailsConcurrency: 8,
    /** MDBList (show batches, 100 per call): TV's own daily allowance on top of the shared cap, and its refresh cadence. */
    mdblist: {
      dailyCap: 250,
      /** Ratings refresh interval (days): a show with a season in the last 30 days or an episode in the next 7: 2; season in the last 90 days: 7; others: 30 (ended for over a year: 90). */
      activeEveryDays: 2,
      recentEveryDays: 7,
      otherEveryDays: 30,
      oldEndedEveryDays: 90,
    },
    /** Budgets: the TV step uses the run up to this share of the run's time; on-demand page views fetch at most this many new shows per UTC day. */
    budgetShare: 0.9,
    onDemandDailyBudget: 300,
  },

  /**
   * TMDB's API Terms of Use (§1.C) don't allow keeping TMDB data for more than 6 months. `src/sync/retention.ts` (step `pnpm sync:retention`)
   * refreshes, or deletes when nothing needs it, every TMDB-derived row (movies, shows, collections, season / episode caches) older than
   * `maxAgeDays`, oldest first. 150 days leaves a month of slack before the 6-month limit.
   */
  retention: {
    maxAgeDays: 150,
    /** Most rows (per kind) one run takes on; the rest waits for the next run (the sync runs three times a day). */
    perRun: 3000,
    /** TMDB requests in flight at once (the normal sync uses 4-8). */
    concurrency: 4,
  },

  /** Discover passes: release types × monetization groups. */
  discover: {
    releaseTypes: ["2|3", "4", "5"],
    monetization: ["flatrate|free|ads", "rent|buy"],
    maxPages: 500,
    /**
     * Other countries' new-release passes (their watch providers, primary release date from `releaseCutoff`): only titles with this many TMDB
     * votes (TMDB's date data there is sparse; the reference country's own passes already cover everything that is also on sale there).
     */
    watchableMinVotes: 3,
  },
} as const;
