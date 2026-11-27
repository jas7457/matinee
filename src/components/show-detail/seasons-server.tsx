import { db } from "@/db";
import { getSeasonUI, getTrackingData } from "@/lib/tv-ui-queries";
import { SeasonsSection } from "./seasons";

/**
 * The Seasons section's server half: fills the season / episode cache for the show (the first view of a show reads TMDB once; `getShowSeasons`
 * is budgeted and a TMDB failure falls back to what is stored), reads the viewer's progress (nothing watched when signed out) and, when the
 * URL names a season (`?season=2`), its episodes, so a link lands on them without a round trip. Nothing to show → nothing rendered.
 */
export async function Seasons({ showId, userId, season, defaultVisibility }: { showId: number; userId: string | null; season: number | null; defaultVisibility?: "private" | "friends" | "public" }) {
  const data = await getTrackingData(db, userId, showId, { ensure: true }).catch((e) => {
    console.error(`seasons of show ${showId} failed:`, e instanceof Error ? e.message : e);
    return null;
  });
  if (!data || !data.hasEpisodes) return null;
  const known = [...data.seasons, ...(data.specials ? [data.specials] : [])].some((s) => s.season === season);
  const open = known ? season : null;
  const episodes = open !== null ? await getSeasonUI(db, userId, showId, open).catch(() => null) : null;
  return <SeasonsSection initial={data} initialSeason={open} initialEpisodes={open !== null && episodes ? { [open]: episodes } : {}} defaultVisibility={defaultVisibility} />;
}
