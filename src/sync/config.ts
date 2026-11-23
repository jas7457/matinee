/** Everything tunable about the sync lives here. */
export const SYNC_CONFIG = {
  /** A movie's earliest US release (theatrical/digital/physical) must be on or after this date. */
  releaseCutoff: "2026-01-01",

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
  /** Don't start a new discovery cycle sooner than this after the last one began. */
  minCycleGapMs: 6 * 3_600_000,
  /** An unfinished cycle older than this is abandoned and discovery restarts. */
  maxCycleAgeMs: 3 * 86_400_000,

  /** Never exceed this many MDBList requests per UTC day (hard limit is 1,000). */
  mdblistDailyCap: 950,
  mdblistBatchSize: 100,

  /** Discover passes: release types × monetization groups. */
  discover: {
    releaseTypes: ["2|3", "4", "5"],
    monetization: ["flatrate|free|ads", "rent|buy"],
    maxPages: 500,
  },
} as const;
