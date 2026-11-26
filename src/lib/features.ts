/**
 * Feature flags. Read at build time (`NEXT_PUBLIC_*` values are inlined into the client bundle too), so changing one
 * means setting the variable in Vercel (or `.env.local`) and redeploying / restarting `next dev`.
 */

/** The TV side of the site: the TV tab, the TV pages' navigation and TV results in search. Off unless `NEXT_PUBLIC_TV_ENABLED=1`. */
export const TV_ENABLED = process.env.NEXT_PUBLIC_TV_ENABLED === "1";
