import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
const searchMulti = vi.fn();
const searchMovies = vi.fn();
const searchPeople = vi.fn();
const searchTv = vi.fn();
const flags = vi.hoisted(() => ({ tv: false }));
vi.mock("@/lib/features", () => ({
  get TV_ENABLED() {
    return flags.tv;
  },
}));
vi.mock("@/lib/tmdb-search", () => ({ searchTv: (q: string, p: number) => searchTv(q, p), searchMulti: (q: string) => searchMulti(q), searchMovies: (q: string, p: number) => searchMovies(q, p), searchPeople: (q: string, p: number) => searchPeople(q, p) }));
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
    searchTv.mockReset();
    flags.tv = false;
  });

  it("rejects missing, short and over-long queries without calling TMDB", async () => {
    for (const qs of ["", "?q=", "?q=a", `?q=${"x".repeat(81)}`, "?q=ab&type=anime", "?q=ab&page=0"]) {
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

  const show = (i: number) => ({ id: 900 + i, name: `Show ${i}`, firstAirDate: "2022-02-18", posterPath: "/s.jpg" });

  it("adds TV shows (poster, name, year) next to movies and people when the TV side is on", async () => {
    flags.tv = true;
    searchMulti.mockResolvedValue({ movies: [{ id: 1, title: "Known", releaseDate: "2026-11-01", posterPath: "/a.jpg" }], tv: Array.from({ length: 6 }, (_, i) => show(i)), tvFirst: true, peopleFirst: false, people: [] });
    const body = await (await call("?q=severance", "5.5.5.5")).json();
    expect(body.tv).toHaveLength(3);
    expect(body.tv[0]).toEqual({ id: 900, name: "Show 0", year: "2022", posterPath: "/s.jpg" });
    expect(body.tvFirst).toBe(true);
    expect(body.movies).toHaveLength(1);
  });

  it("returns no TV shows while the TV side is off, even if TMDB hits were cached with them", async () => {
    searchMulti.mockResolvedValue({ movies: [], tv: [show(0)], tvFirst: true, peopleFirst: false, people: [] });
    const body = await (await call("?q=severance", "6.6.6.6")).json();
    expect(body.tv).toEqual([]);
    expect(body.tvFirst).toBe(false);
  });

  it("type=tv pages through TMDB's TV results, and is empty when the TV side is off", async () => {
    searchTv.mockResolvedValue({ results: [show(1), show(1), show(2)], page: 2, totalPages: 4, totalResults: 70 });
    const off = await (await call("?q=severance&type=tv&page=2", "7.7.7.7")).json();
    expect(off.tv).toEqual([]);
    expect(searchTv).not.toHaveBeenCalled();
    flags.tv = true;
    const on = await (await call("?q=severance&type=tv&page=2", "8.8.8.8")).json();
    expect(searchTv).toHaveBeenCalledWith("severance", 2);
    expect(on.tv.map((t: { id: number }) => t.id)).toEqual([901, 902]);
    expect(on).toMatchObject({ movies: [], people: [], page: 2, totalPages: 4 });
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
