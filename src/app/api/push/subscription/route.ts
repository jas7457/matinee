import { NextResponse } from "next/server";
import { db } from "@/db";
import { saveSubscription } from "@/lib/push-subscriptions";
import { pushSubscribeInput } from "@/lib/push-validation";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";

/**
 * POST { endpoint, keys }: the service worker's `pushsubscriptionchange` handler re-registers a renewed subscription here (a worker can't call a
 * server action). Same rules as `subscribePushAction`: the user comes from the session cookie, the body is validated by zod (known push-service
 * hosts only), rate limited. CSRF: a JSON content type (a cross-site form can't send one without a CORS preflight, which we don't answer) AND, when
 * the browser sends an Origin, it must be ours.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ ok: false }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ ok: false }, { status: 415 });
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ ok: false }, { status: 401 });
  const parsed = pushSubscribeInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    await checkRate(db, u.id, "push");
    await saveSubscription(db, u.id, parsed.data, request.headers.get("user-agent"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ ok: false }, { status: 429 });
    console.error("push subscription route failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
