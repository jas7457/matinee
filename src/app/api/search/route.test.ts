import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
const searchMulti = vi.fn();
const searchMovies = vi.fn();
const searchPeople = vi.fn();
vi.mock("@/lib/tmdb-search", () => ({ searchMulti: (q: string) => searchMulti(q), searchMovies: (q: string, p: number) => searchMovies(q, p), searchPeople: (q: string, p: number) => searchPeople(q, p) }));
vi.mock("@/lib/search-db", () => ({
  getKnownMovies: async (_db: unknown, ids: number[]) => new Map(ids.includes(1) ? [[1, { item: { tmdbId: 1, title: "Known", posterPath: null, usTheatricalDate: "2026-11-01", homeReleaseDate: null, where: [], genres: [] }, usDigitalDate: null, usPhysicalDate: null, mdblistDigitalDate: null, inTheaters: true, isListed: false }]] : []),
}));

import { GET } from "./route";

const call = (qs: string, ip = "9.9.9.9") => GET(new Request(`http://localhost/api/search${qs}`, { headers: { "x-forwarded-for": ip } }));

describe("GET /api/search", () => {
  beforeEach(() => {
    searchMulti.mockReset();
    searchMovies.mockReset();
    searchPeople.mockReset();
  });

  it("rejects missing, short and over-long queries without calling TMDB", async () => {
    for (const qs of ["", "?q=", "?q=a", `?q=${"x".repeat(81)}`, "?q=ab&type=tv", "?q=ab&page=0"]) {
      const res = await call(qs, `ip-${qs}`);
      expect(res.status, qs).toBe(400);
    }
    expect(searchMulti).not.toHaveBeenCalled();
  });

  it("merges TMDB results with what we know and trims the lists", async () => {
    searchMulti.mockResolvedValue({
      movies: [
        { id: 1, title: "Known", releaseDate: "2026-11-01", posterPath: "/a.jpg" },
        { id: 2, title: "Unknown", releaseDate: "2999-01-01", posterPath: null },
        ...Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, title: `M${i}`, releaseDate: null, posterPath: null })),
      ],
      peopleFirst: true,
      people: Array.from({ length: 8 }, (_, i) => ({ id: 500 + i, name: `P${i}`, profilePath: null, department: "Acting", knownFor: [] })),
    });
    const res = await call("?q=Odyssey", "1.1.1.1");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(searchMulti).toHaveBeenCalledWith("Odyssey");
    expect(body.peopleFirst).toBe(true);
    expect(body.movies).toHaveLength(4);
    expect(body.people).toHaveLength(3);
    expect(body.movies[0]).toMatchObject({ id: 1, label: "In theaters" });
    expect(body.movies[1]).toMatchObject({ id: 2, label: expect.stringMatching(/^Coming /) });
  });

  it("rate-limits per IP", async () => {
    searchMulti.mockResolvedValue({ movies: [], people: [] });
    const statuses: number[] = [];
    for (let i = 0; i < 62; i++) statuses.push((await call("?q=nolan", "2.2.2.2")).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
    expect((await call("?q=nolan", "3.3.3.3")).status).toBe(200);
  });

  it("answers 502 when TMDB fails", async () => {
    searchMulti.mockRejectedValue(new Error("down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call("?q=nolan", "4.4.4.4")).status).toBe(502);
    err.mockRestore();
  });
});
