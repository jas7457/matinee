import { NextResponse } from "next/server";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { parsePreviewId, wantsNoScores } from "@/lib/preview";
import { getShowPreviewPublic } from "@/lib/show-preview";

/** The TV twin of `/api/movie-preview/[id]`: the same for everybody (cached, nothing about the viewer: that is `/me`), digits-only id, per-IP rate limit. */
const limiter = createLimiter(90, 60_000);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": status === 200 ? "public, max-age=300, s-maxage=600, stale-while-revalidate=1800" : "no-store", ...headers } });

export async function GET(request: Request, ctx: RouteContext<"/api/show-preview/[id]">) {
  const id = parsePreviewId((await ctx.params).id);
  if (id === null) return json({ error: "Not a show id." }, 400);
  if (!limiter.hit(clientIp(request.headers))) return json({ error: "Too many requests. Try again in a minute." }, 429, { "retry-after": "30" });
  try {
    const preview = await getShowPreviewPublic(id);
    // `?s=0` (spoiler-free viewers): the cached answer is trimmed here, so the scores never leave the server for them.
    return preview ? json(wantsNoScores(request.url) ? { ...preview, scores: null } : preview) : json({ error: "Not found." }, 404);
  } catch (err) {
    console.error("show preview failed:", err instanceof Error ? err.message : err);
    return json({ error: "The preview is unavailable right now." }, 502);
  }
}
