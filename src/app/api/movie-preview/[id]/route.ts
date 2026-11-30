import { NextResponse } from "next/server";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { getPreviewPublic } from "@/lib/movie-preview";
import { parsePreviewId, wantsNoScores } from "@/lib/preview";

/**
 * The hover preview card's data: the same for everybody, so it is cached (a few minutes in the server cache, longer at the edge)
 * and carries nothing about the viewer (that is `/me`). The id is digits only; per-IP rate limit like the search route.
 * The hover card fetches this once per movie and keeps it in memory.
 */
const limiter = createLimiter(90, 60_000);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": status === 200 ? "public, max-age=300, s-maxage=600, stale-while-revalidate=1800" : "no-store", ...headers } });

export async function GET(request: Request, ctx: RouteContext<"/api/movie-preview/[id]">) {
  const id = parsePreviewId((await ctx.params).id);
  if (id === null) return json({ error: "Not a movie id." }, 400);
  if (!limiter.hit(clientIp(request.headers))) return json({ error: "Too many requests. Try again in a minute." }, 429, { "retry-after": "30" });
  try {
    const preview = await getPreviewPublic(id);
    // `?s=0` (spoiler-free viewers): the cached answer is trimmed here, so the scores never leave the server for them.
    return preview ? json(wantsNoScores(request.url) ? { ...preview, scores: null } : preview) : json({ error: "Not found." }, 404);
  } catch (err) {
    console.error("movie preview failed:", err instanceof Error ? err.message : err);
    return json({ error: "The preview is unavailable right now." }, 502);
  }
}
