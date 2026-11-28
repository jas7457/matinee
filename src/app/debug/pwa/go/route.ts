import { NextResponse } from "next/server";
import { LAB_TARGET } from "@/lib/link-lab";

/**
 * GET /debug/pwa/go: a harmless in-scope URL that answers 302 to TMDB (a fixed address, never taken from the request: no open redirect).
 * It has the same shape as /auth/start/google (a link on our origin that redirects to another site), for the link lab's test G.
 */
export function GET() {
  const res = NextResponse.redirect(LAB_TARGET, 302);
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex");
  return res;
}
