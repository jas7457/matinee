import { NextResponse } from "next/server";
import { db } from "@/db";
import { searchUsers } from "@/lib/friends";
import { clientIp } from "@/lib/ip-rate-limit";
import { DROPDOWN_USERS, normalizeQuery } from "@/lib/search";
import { userSearchLimiter } from "@/lib/search-limit";
import { getSessionUser } from "@/lib/session";

/**
 * Matinee users for the type-ahead dropdown. Separate from `/api/search` because the answer depends on WHO asks (blocks, the
 * searcher is left out) and must never sit in a shared cache. Profiles are for signed-in people only (like `/u/<handle>`), so a
 * signed-out visitor gets an empty list. Only { handle, name, image } leave the server; never emails or ids.
 */
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "cache-control": "private, no-store", ...headers } });

export async function GET(request: Request) {
  if (!userSearchLimiter.hit(clientIp(request.headers))) return json({ error: "Too many searches. Try again in a minute." }, 429, { "retry-after": "30" });
  const q = normalizeQuery(new URL(request.url).searchParams.get("q"));
  if (q === null) return json({ error: "Type 2 to 80 characters." }, 400);
  const me = await getSessionUser();
  if (!me) return json({ users: [], signedIn: false }); // the type-ahead stops asking after this
  try {
    const { users } = await searchUsers(db, me.id, q, { limit: DROPDOWN_USERS });
    return json({ users: users.map(({ handle, name, image }) => ({ handle, name, image })), signedIn: true });
  } catch (err) {
    console.error("user search failed:", err instanceof Error ? err.message : err);
    return json({ error: "Search is unavailable right now." }, 502);
  }
}
