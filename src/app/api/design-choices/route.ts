import { eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { syncState } from "@/db/schema";

/**
 * Choices made on the /design-review page (static page in public/design-review), stored in sync_state so the
 * agents can read them later. Shape: { [aspectId]: { option: string, note?: string, at: ISO date } }.
 */
const KEY = "design_review_choices";

type Choice = { option: string; note?: string; at: string };
type Choices = Record<string, Choice>;

async function read(): Promise<Choices> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, KEY));
  return (row?.value as Choices | undefined) ?? {};
}

export async function GET() {
  await connection();
  return Response.json(await read(), { headers: { "cache-control": "no-store" } });
}

const ID = /^[a-z0-9-]{1,60}$/;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const { aspect, option, note } = (body ?? {}) as { aspect?: unknown; option?: unknown; note?: unknown };
  if (typeof aspect !== "string" || !ID.test(aspect) || typeof option !== "string" || !ID.test(option)) {
    return Response.json({ error: "aspect and option must be short slugs" }, { status: 400 });
  }
  const current = await read();
  if (Object.keys(current).length >= 50 && !(aspect in current)) {
    return Response.json({ error: "too many aspects" }, { status: 400 });
  }
  const next: Choices = {
    ...current,
    [aspect]: { option, ...(typeof note === "string" && note.trim() ? { note: note.trim().slice(0, 2000) } : {}), at: new Date().toISOString() },
  };
  await db
    .insert(syncState)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({ target: syncState.key, set: { value: next, updatedAt: sql`now()` } });
  return Response.json(next);
}
