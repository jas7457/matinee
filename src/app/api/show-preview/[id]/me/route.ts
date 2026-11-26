import { NextResponse } from "next/server";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { getPreviewMe } from "@/lib/movie-preview";
import { parsePreviewId } from "@/lib/preview";

/** The viewer's part of a show's hover card (default services, minimums, friends): per request from the session, `private, no-store`, varies by cookie. */
const limiter = createLimiter(90, 60_000);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": "private, no-store", vary: "cookie", ...headers } });

export async function GET(request: Request, ctx: RouteContext<"/api/show-preview/[id]/me">) {
  const id = parsePreviewId((await ctx.params).id);
  if (id === null) return json({ error: "Not a show id." }, 400);
  if (!limiter.hit(clientIp(request.headers))) return json({ error: "Too many requests. Try again in a minute." }, 429, { "retry-after": "30" });
  try {
    return json(await getPreviewMe(id, "tv"));
  } catch (err) {
    console.error("show preview (me) failed:", err instanceof Error ? err.message : err);
    return json({ error: "The preview is unavailable right now." }, 502);
  }
}
