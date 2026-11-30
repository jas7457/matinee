import { previewUrl, type PreviewMe, type PreviewPublic } from "@/lib/preview";

/** The peek's element id (the card's title link points at it with aria-describedby). */
export const PANEL_ID = "hover-preview-panel";

/**
 * In-memory (per tab) cache of preview data, keyed by title key (a movie's id, minus a show's id). The public part is kept for the whole session; the viewer's part
 * (friends, review-count minimums) for a minute, so a friend's new rating shows up soon. In flight requests are shared; failures aren't kept.
 */
const ME_TTL = 60_000;

type Slot<T> = { promise: Promise<T | null>; value?: T | null; at: number };
const pub = new Map<number, Slot<PreviewPublic>>();
const me = new Map<number, Slot<PreviewMe>>();

function load<T>(cache: Map<number, Slot<T>>, id: number, url: string, ttl: number, now = Date.now()): Slot<T> {
  const hit = cache.get(id);
  if (hit && now - hit.at < ttl) return hit;
  const slot: Slot<T> = {
    at: now,
    promise: fetch(url, { credentials: "same-origin" })
      .then(async (res) => {
        // 404 = no such movie (kept: it won't appear later); anything else is a failure worth retrying.
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as T;
      })
      .then((v) => {
        slot.value = v;
        return v;
      })
      .catch(() => {
        if (cache.get(id) === slot) cache.delete(id);
        return null;
      }),
  };
  cache.set(id, slot);
  return slot;
}

/** "Hide ratings": ask the public route to leave the scores out (so they are never sent). Set by TitlesProvider; changing it forgets what was loaded. */
let noScores = false;
export function setPreviewNoScores(on: boolean) {
  if (on === noScores) return;
  noScores = on;
  pub.clear();
}
export const loadPublic = (id: number) => load(pub, id, previewUrl(id, "", noScores), Infinity);
export const loadMe = (id: number) => load(me, id, previewUrl(id, "/me"), ME_TTL);

/** What's already loaded (no request). */
export const peekPublic = (id: number): PreviewPublic | null | undefined => pub.get(id)?.value;
export const peekMe = (id: number): PreviewMe | null | undefined => {
  const s = me.get(id);
  return s && Date.now() - s.at < ME_TTL ? s.value : undefined;
};
