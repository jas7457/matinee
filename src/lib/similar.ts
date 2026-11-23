/** "More like this": pick which listed movies to suggest next to a movie. Pure (no I/O); the queries live in movies-query.ts. */

export type SimilarCandidate = {
  id: number;
  genreIds: number[];
  /** Tomatometer (only if it counts, i.e. enough reviews), else null. */
  score: number | null;
  language: string | null;
};

export type SimilarInput = {
  /** The movie itself (never suggested). */
  id: number;
  genreIds: number[];
  language: string | null;
  /** TMDB's `/recommendations` and `/similar` ids, best first. */
  recommendedIds: number[];
  similarIds: number[];
  /** Listed movies we could suggest. */
  candidates: SimilarCandidate[];
  limit: number;
};

/**
 * Order: TMDB's recommendations, then TMDB's similar, (only those we list) → then the listed movies that share
 * the most genres (same original language first on ties) → then the better Tomatometer, newest id last.
 */
export function pickSimilar(input: SimilarInput): number[] {
  const { id, candidates, limit } = input;
  const byId = new Map(candidates.filter((c) => c.id !== id).map((c) => [c.id, c]));
  const out: number[] = [];
  const seen = new Set<number>();
  const take = (c: SimilarCandidate | undefined) => {
    if (c && !seen.has(c.id) && out.length < limit) {
      seen.add(c.id);
      out.push(c.id);
    }
  };

  for (const rid of input.recommendedIds) take(byId.get(rid));
  for (const sid of input.similarIds) take(byId.get(sid));

  const mine = new Set(input.genreIds);
  const shared = (c: SimilarCandidate) => c.genreIds.filter((g) => mine.has(g)).length;
  const rest = [...byId.values()]
    .filter((c) => !seen.has(c.id) && shared(c) > 0)
    .sort(
      (a, b) =>
        shared(b) - shared(a) ||
        Number(b.language === input.language) - Number(a.language === input.language) ||
        (b.score ?? -1) - (a.score ?? -1) ||
        b.id - a.id,
    );
  for (const c of rest) take(c);
  return out;
}
