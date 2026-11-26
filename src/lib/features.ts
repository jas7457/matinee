/**
 * Feature flags. Read at build time (`NEXT_PUBLIC_*` values are inlined into the client bundle too), so changing one
 * means setting the variable in Vercel (or `.env.local`) and redeploying / restarting `next dev`.
 */

/**
 * The TV side of the site: the TV tab, the TV pages (`/tv`, `/tv/[id]`), the Library's TV tab and TV results in search.
 * **On by default.** Kill switch: set `NEXT_PUBLIC_TV_ENABLED=0` (exactly "0") in Vercel and redeploy; the site is then movies only, as before.
 */
export const TV_ENABLED = process.env.NEXT_PUBLIC_TV_ENABLED !== "0";
