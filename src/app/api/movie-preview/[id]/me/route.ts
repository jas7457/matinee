import { NextResponse } from "next/server";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { getPreviewMe } from "@/lib/movie-preview";
import { parsePreviewId } from "@/lib/preview";

/**
 * The viewer's part of the hover card (default services, review-count minimums, what friends did with the movie). Read from the
 * session / cookie on every request and never cached by anyone: `private, no-store`, and it varies by cookie.
 */
const limiter = createLimiter(90, 60_000);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": "private, no-store", vary: "cookie", ...headers } });

export async function GET(request: Request, ctx: RouteContext<"/api/movie-preview/[id]/me">) {
  const id = parsePreviewId((await ctx.params).id);
  if (id === null) return json({ error: "Not a movie id." }, 400);
  if (!limiter.hit(clientIp(request.headers))) return json({ error: "Too many requests. Try again in a minute." }, 429, { "retry-after": "30" });
  try {
    return json(await getPreviewMe(id));
  } catch (err) {
    console.error("movie preview (me) failed:", err instanceof Error ? err.message : err);
    return json({ error: "The preview is unavailable right now." }, 502);
  }
}
