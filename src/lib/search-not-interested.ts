import "server-only";
import { db } from "@/db";
import { notInterestedAmong } from "./not-interested";
import { titleKey } from "./title-key";

/**
 * Title keys (a show's is negative) of these titles the user marked "Not interested". Every page that keeps marked titles in view (search, lists,
 * the Library, profiles, the series row) passes them to its `TitlesProvider`, so the card shows its marker and the menu its check. Never throws.
 */
export async function searchNotInterested(userId: string, movieIds: number[], showIds: number[]): Promise<number[]> {
  try {
    const [m, t] = await Promise.all([notInterestedAmong(db, userId, "movie", movieIds), notInterestedAmong(db, userId, "tv", showIds)]);
    return [...m.map((id) => titleKey("movie", id)), ...t.map((id) => titleKey("tv", id))];
  } catch (err) {
    console.error("not-interested lookup failed:", err instanceof Error ? err.message : err);
    return [];
  }
}
