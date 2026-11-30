import { describe, expect, it, vi } from "vitest";
import { fetchOmdbSeason, parseOmdbDate, parseOmdbRating, parseOmdbSeason } from "./omdb";

const season = (episodes: unknown[]) => ({ Title: "Severance", Season: "1", totalSeasons: "2", Episodes: episodes, Response: "True" });

describe("parseOmdbRating", () => {
  it("reads IMDb's one-decimal ratings; N/A and junk are null", () => {
    expect(parseOmdbRating("8.4")).toBe(8.4);
    expect(parseOmdbRating("10")).toBe(10);
    expect(parseOmdbRating("10.0")).toBe(10);
    expect(parseOmdbRating(" 7.0 ")).toBe(7);
    for (const v of ["N/A", "", "0", "0.5", "11", "9.55", "abc", "8,4", null, undefined, 8.4, {}]) expect(parseOmdbRating(v), String(v)).toBeNull();
  });
});

describe("parseOmdbDate", () => {
  it("ISO and '18 Feb 2022' → ISO; N/A, junk and impossible dates → null", () => {
    expect(parseOmdbDate("2022-02-18")).toBe("2022-02-18");
    expect(parseOmdbDate("18 Feb 2022")).toBe("2022-02-18");
    expect(parseOmdbDate("1 Jan 1999")).toBe("1999-01-01");
    for (const v of ["N/A", "", "2022-02-30", "2022-13-01", "Feb 2022", "0000-00-00", null, 5]) expect(parseOmdbDate(v), String(v)).toBeNull();
  });
});

describe("parseOmdbSeason", () => {
  it("a season: episode numbers, titles, dates, ratings (N/A → null), valid IMDb ids only", () => {
    const r = parseOmdbSeason(200, season([
      { Title: "Good News About Hell", Released: "2022-02-18", Episode: "1", imdbRating: "8.7", imdbID: "tt11280794" },
      { Title: "Half Loop", Released: "2022-02-18", Episode: "2", imdbRating: "N/A", imdbID: "tt11280796" },
      { Title: "Odd", Episode: "3", imdbRating: "8.0", imdbID: "javascript:alert(1)" },
    ]));
    expect(r).toEqual({
      kind: "ok",
      episodes: [
        { episode: 1, title: "Good News About Hell", released: "2022-02-18", rating: 8.7, imdbId: "tt11280794" },
        { episode: 2, title: "Half Loop", released: "2022-02-18", rating: null, imdbId: "tt11280796" },
        { episode: 3, title: "Odd", released: null, rating: 8, imdbId: null },
      ],
    });
  });

  it("keeps repeated numbers and entries without a number (they can still match by date or title); drops junk", () => {
    const r = parseOmdbSeason(200, season([{ Episode: "N/A", imdbRating: "8.0" }, { Episode: "1", imdbRating: "7.1" }, { Episode: "1", Title: "Again", imdbRating: "9.9" }, null, "x", { Episode: "-2" }, { Episode: "N/A", Title: "Special", Released: "18 Feb 2022" }]));
    expect(r).toEqual({
      kind: "ok",
      episodes: [
        { episode: 1, title: null, released: null, rating: 7.1, imdbId: null },
        { episode: 1, title: "Again", released: null, rating: 9.9, imdbId: null },
        { episode: null, title: "Special", released: "2022-02-18", rating: null, imdbId: null },
      ],
    });
  });

  it("an empty season is still ok (nothing rated)", () => {
    expect(parseOmdbSeason(200, season([]))).toEqual({ kind: "ok", episodes: [] });
  });

  it("errors: not found, the daily limit (HTTP 401), a bad key, anything else", () => {
    expect(parseOmdbSeason(200, { Response: "False", Error: "Series or season not found!" })).toEqual({ kind: "not_found" });
    expect(parseOmdbSeason(200, { Response: "False", Error: "Incorrect IMDb ID." })).toEqual({ kind: "rejected", message: "Incorrect IMDb ID." });
    expect(parseOmdbSeason(200, { Response: "False", Error: "Error getting data." })).toEqual({ kind: "rejected", message: "Error getting data." });
    expect(parseOmdbSeason(401, { Response: "False", Error: "Request limit reached!" })).toEqual({ kind: "limit" });
    expect(parseOmdbSeason(401, { Response: "False", Error: "Invalid API key!" })).toEqual({ kind: "key" });
    expect(parseOmdbSeason(401, null)).toEqual({ kind: "key" });
    expect(parseOmdbSeason(503, null)).toEqual({ kind: "error", message: "HTTP 503" });
    expect(parseOmdbSeason(200, "nope")).toEqual({ kind: "error", message: "HTTP 200" });
    expect(parseOmdbSeason(200, { Response: "True" })).toEqual({ kind: "rejected", message: "no episodes in the answer" }); // HTTP 200 but no episodes: OMDb's verdict, retried tomorrow
    expect(parseOmdbSeason(502, { Response: "False", Error: "bad gateway" })).toEqual({ kind: "error", message: "bad gateway" }); // not 200: a server problem
  });
});

describe("fetchOmdbSeason", () => {
  const reply = (status: number, body: unknown) => vi.fn((url: string) => Promise.resolve(url && new Response(JSON.stringify(body), { status })) as Promise<Response>);

  it("asks for the show's season by IMDb id with the key", async () => {
    const f = reply(200, season([{ Episode: "1", imdbRating: "9.0", imdbID: "tt1234567" }]));
    const r = await fetchOmdbSeason("tt11280740", 2, "SECRET", f as unknown as typeof fetch);
    expect(r).toEqual({ kind: "ok", episodes: [{ episode: 1, title: null, released: null, rating: 9, imdbId: "tt1234567" }] });
    const url = new URL(f.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://www.omdbapi.com/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ apikey: "SECRET", i: "tt11280740", Season: "2" });
  });

  it("never throws: network errors and non-JSON become an error result without the key in it", async () => {
    const down = vi.fn(async () => {
      throw new Error("fetch failed");
    });
    expect(await fetchOmdbSeason("tt11280740", 1, "SECRET", down as unknown as typeof fetch)).toEqual({ kind: "error", message: "fetch failed" });
    const html = vi.fn(async () => new Response("<html>", { status: 502 }));
    expect(await fetchOmdbSeason("tt11280740", 1, "SECRET", html as unknown as typeof fetch)).toEqual({ kind: "error", message: "HTTP 502" });
    expect(await fetchOmdbSeason("tt11280740", 1, "SECRET", reply(401, { Response: "False", Error: "Request limit reached!" }) as unknown as typeof fetch)).toEqual({ kind: "limit" });
  });

  it("refuses a bad id or season without a request", async () => {
    const f = reply(200, {});
    expect(await fetchOmdbSeason("not-an-id", 1, "K", f as unknown as typeof fetch)).toEqual({ kind: "not_found" });
    expect(await fetchOmdbSeason("tt1234567", 0, "K", f as unknown as typeof fetch)).toEqual({ kind: "not_found" });
    expect(f).not.toHaveBeenCalled();
  });
});
