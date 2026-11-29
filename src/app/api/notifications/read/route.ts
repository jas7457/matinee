import { NextResponse } from "next/server";
import { db } from "@/db";
import { markRead } from "@/lib/notifications";
import { markNotificationReadInput } from "@/lib/push-validation";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";

/**
 * POST { id }: the service worker's `notificationclick` marks the tapped push's notification read here, BEFORE it opens the page (a worker can't
 * call a server action, and destination pages stay free of bookkeeping; nothing in a URL ever writes). Rules: the user comes from the session
 * cookie only (never the body), `id` is a zod uuid, only the user's own notification is touched (someone else's id or an unknown one is a
 * no-op that looks the same: 200, so ids can't be probed), idempotent (reading twice is fine), rate limited (`write`). CSRF: a JSON content
 * type (a cross-site form can't send one without a CORS preflight, which we don't answer) AND, when the browser sends an Origin, it must be ours.
 * Answers `{ ok, unread }` so the worker can set the app badge.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ ok: false }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ ok: false }, { status: 415 });
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ ok: false }, { status: 401 });
  const parsed = markNotificationReadInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    await checkRate(db, u.id, "write");
    const unread = await markRead(db, u.id, parsed.data.id);
    return NextResponse.json({ ok: true, unread });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ ok: false }, { status: 429 });
    console.error("mark-read route failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
