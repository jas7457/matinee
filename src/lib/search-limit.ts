import "server-only";
import { createLimiter } from "./ip-rate-limit";

/** One limiter for every search entry point (the type-ahead route and the search page's "Load more"): 60 requests/minute per IP. */
export const searchLimiter = createLimiter(60, 60_000);
