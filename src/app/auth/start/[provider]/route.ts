import { NextResponse, type NextRequest } from "next/server";
import { getAuth } from "@/lib/auth";
import { configuredProviders, safeNext, type ProviderId } from "@/lib/auth-config";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";

/**
 * GET /auth/start/google?next=/movie/1: starts the OAuth sign-in as a plain top-level navigation and answers with a 302 to the provider.
 *
 * Why not the client's `signIn.social()` (a fetch, then `location.href = providerUrl`): in the installed iPhone app (home-screen PWA) a navigation
 * to another site that happens AFTER an await is no longer the person's tap, and iOS answered it with "Safari cannot open the page because the
 * address is invalid". A link the person taps → our own page (in scope) → server redirect to Google is the same shape as the owner's working PWA
 * (Spotify login: synchronous navigation on tap). Same Better Auth code path on the server: state + PKCE cookies are set on this response.
 */
const limiter = createLimiter(20, 60_000);

export async function GET(req: NextRequest, ctx: RouteContext<"/auth/start/[provider]">) {
  const { provider } = await ctx.params;
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const back = (q: string) => NextResponse.redirect(new URL(`/sign-in?${q}&next=${encodeURIComponent(next)}`, req.nextUrl.origin), 303);
  const auth = getAuth();
  if (!auth || !(configuredProviders() as string[]).includes(provider)) return back("error=1");
  if (!limiter.hit(clientIp(req.headers))) return back("error=busy");
  try {
    const res = await auth.api.signInSocial({
      body: {
        provider: provider as ProviderId,
        callbackURL: `/welcome?next=${encodeURIComponent(next)}`,
        errorCallbackURL: `/sign-in?error=1&next=${encodeURIComponent(next)}`,
      },
      headers: req.headers,
      asResponse: true,
    });
    const data = (await res.json().catch(() => null)) as { url?: string } | null;
    if (!res.ok || !data?.url) return back("error=1");
    const out = NextResponse.redirect(data.url, 302);
    // The OAuth state / PKCE cookies Better Auth set: they must ride on this redirect.
    for (const c of res.headers.getSetCookie()) out.headers.append("set-cookie", c);
    out.headers.set("cache-control", "no-store");
    return out;
  } catch (err) {
    console.error("sign-in start failed:", err instanceof Error ? err.message : err);
    return back("error=1");
  }
}
