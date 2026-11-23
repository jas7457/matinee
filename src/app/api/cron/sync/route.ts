import { createDb } from "@/db/client";
import { SYNC_CONFIG } from "@/sync/config";
import { runSync, type SyncDb } from "@/sync/run";

export const maxDuration = 60;

/** Daily Vercel Cron: runs one time-boxed batch of the sync. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const summary = await runSync(createDb() as unknown as SyncDb, { budgetMs: SYNC_CONFIG.runBudgetMs });
    return Response.json(summary);
  } catch (err) {
    console.error("sync failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "sync failed" }, { status: 500 });
  }
}
