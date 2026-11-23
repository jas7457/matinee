import { createDb } from "@/db/client";
import { SYNC_CONFIG } from "@/sync/config";
import { runLinksSync } from "@/sync/links";
import type { SyncDb } from "@/sync/run";

export const maxDuration = 60;

/** Daily Vercel Cron: spends today's allowance of the Streaming Availability quota on direct watch links. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const summary = await runLinksSync(createDb() as unknown as SyncDb, { deadline: Date.now() + SYNC_CONFIG.runBudgetMs });
    return Response.json(summary);
  } catch (err) {
    console.error("links sync failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "links sync failed" }, { status: 500 });
  }
}
