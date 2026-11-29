import "server-only";
import { db } from "@/db";
import { notInterestedAmong } from "./not-interested";
import { titleKey } from "./title-key";

/** Title keys (a show's is negative) of these search results the user marked "Not interested": search keeps them, with a marker. Never throws. */
export async function searchNotInterested(userId: string, movieIds: number[], showIds: number[]): Promise<number[]> {
  try {
    const [m, t] = await Promise.all([notInterestedAmong(db, userId, "movie", movieIds), notInterestedAmong(db, userId, "tv", showIds)]);
    return [...m.map((id) => titleKey("movie", id)), ...t.map((id) => titleKey("tv", id))];
  } catch (err) {
    console.error("not-interested lookup failed:", err instanceof Error ? err.message : err);
    return [];
  }
}
