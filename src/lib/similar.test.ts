import { describe, expect, it } from "vitest";
import { pickSimilar, type SimilarCandidate } from "./similar";

const c = (id: number, genreIds: number[], score: number | null = null, language = "en"): SimilarCandidate => ({ id, genreIds, score, language });
const base = { id: 1, genreIds: [1, 2], language: "en", recommendedIds: [], similarIds: [], limit: 5 };

describe("pickSimilar", () => {
  it("puts TMDB recommendations first (in their order), then similar, only if listed", () => {
    const candidates = [c(10, [9]), c(11, [1]), c(12, [3]), c(13, [1, 2])];
    const out = pickSimilar({ ...base, candidates, recommendedIds: [99, 12, 10], similarIds: [11, 12] });
    expect(out.slice(0, 3)).toEqual([12, 10, 11]); // 99 isn't listed; 12 isn't repeated
  });

  it("fills with the most shared genres, then same language, then score", () => {
    const candidates = [c(10, [1], 90), c(11, [1, 2], 40), c(12, [1], 95, "ko"), c(13, [1], 50), c(14, [5], 99)];
    expect(pickSimilar({ ...base, candidates })).toEqual([11, 10, 13, 12]); // 14 shares no genre: dropped
  });

  it("never suggests the movie itself and respects the limit", () => {
    const candidates = [c(1, [1, 2], 99), c(2, [1], 80), c(3, [1], 70), c(4, [1], 60)];
    expect(pickSimilar({ ...base, candidates, limit: 2 })).toEqual([2, 3]);
    expect(pickSimilar({ ...base, candidates, recommendedIds: [1] })).not.toContain(1);
  });

  it("returns nothing when nothing is related", () => {
    expect(pickSimilar({ ...base, candidates: [c(5, [7])] })).toEqual([]);
    expect(pickSimilar({ ...base, candidates: [] })).toEqual([]);
  });

  it("breaks full ties by newest id", () => {
    expect(pickSimilar({ ...base, candidates: [c(5, [1], 70), c(6, [1], 70)] })).toEqual([6, 5]);
  });
});
