import { beforeEach, describe, expect, it, vi } from "vitest";

const getPreviewPublic = vi.fn();
const getPreviewMe = vi.fn();
vi.mock("@/lib/movie-preview", () => ({ getPreviewPublic: (id: number) => getPreviewPublic(id), getPreviewMe: (id: number) => getPreviewMe(id) }));

import { GET as getMe } from "./[id]/me/route";
import { GET as getPublic } from "./[id]/route";

const req = (path: string, ip = "9.9.9.9") => new Request(`http://localhost${encodeURI(path)}`, { headers: { "x-forwarded-for": ip } });
const pub = (id: string, ip?: string) => getPublic(req(`/api/movie-preview/${id}`, ip), { params: Promise.resolve({ id }) } as never);
const me = (id: string, ip?: string) => getMe(req(`/api/movie-preview/${id}/me`, ip), { params: Promise.resolve({ id }) } as never);

describe("GET /api/movie-preview/[id]", () => {
  beforeEach(() => {
    getPreviewPublic.mockReset();
    getPreviewMe.mockReset();
  });

  it("rejects anything but 1–8 digits before touching the database or TMDB", async () => {
    const bads = ["abc", "0", "-1", "1e3", "1.5", "123456789", "%20", "12 ", "٣"];
    for (const [i, bad] of bads.entries()) {
      expect((await pub(bad, `7.7.7.${i}`)).status, bad).toBe(400);
      expect((await me(bad, `8.8.8.${i}`)).status, bad).toBe(400);
    }
    expect(getPreviewPublic).not.toHaveBeenCalled();
    expect(getPreviewMe).not.toHaveBeenCalled();
  });

  it("returns the payload as JSON, cacheable and shared", async () => {
    getPreviewPublic.mockResolvedValue({ id: 550, title: "Fight Club", known: true });
    const res = await pub("550", "1.1.1.1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 550, title: "Fight Club", known: true });
    expect(getPreviewPublic).toHaveBeenCalledWith(550);
    const cc = res.headers.get("cache-control")!;
    expect(cc).toMatch(/public/);
    expect(cc).toMatch(/s-maxage/);
    expect(getPreviewMe).not.toHaveBeenCalled(); // the public route never looks at the viewer
  });

  it("?s=0 (a spoiler-free viewer's browser) leaves the scores out of the answer; without it they are there", async () => {
    const full = { id: 550, title: "Fight Club", scores: { tomatometer: { value: 79, count: 200 }, popcornmeter: { value: 96, count: 9000 }, imdb: { value: 8.8, count: 2000000 } } };
    getPreviewPublic.mockResolvedValue(full);
    const noScores = await getPublic(req("/api/movie-preview/550?s=0", "5.5.5.5"), { params: Promise.resolve({ id: "550" }) } as never);
    expect(await noScores.json()).toEqual({ id: 550, title: "Fight Club", scores: null });
    const plain = await getPublic(req("/api/movie-preview/550", "5.5.5.5"), { params: Promise.resolve({ id: "550" }) } as never);
    expect(((await plain.json()) as typeof full).scores.imdb.value).toBe(8.8);
  });

  it("404 for a movie that doesn't exist (not cached), 502 when the lookup fails", async () => {
    getPreviewPublic.mockResolvedValueOnce(null);
    const res = await pub("123", "2.2.2.2");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    getPreviewPublic.mockRejectedValueOnce(new Error("db down"));
    const err = await pub("124", "2.2.2.2");
    expect(err.status).toBe(502);
    expect(JSON.stringify(await err.json())).not.toContain("db down");
  });

  it("rate-limits per IP", async () => {
    getPreviewPublic.mockResolvedValue({ id: 1 });
    const statuses: number[] = [];
    for (let i = 0; i < 92; i++) statuses.push((await pub("1", "3.3.3.3")).status);
    expect(statuses.slice(0, 90).every((s) => s === 200)).toBe(true);
    expect(statuses[90]).toBe(429);
    expect((await pub("1", "4.4.4.4")).status).toBe(200);
  });
});

describe("GET /api/movie-preview/[id]/me", () => {
  it("is private, never cached by anyone, and varies by cookie", async () => {
    getPreviewMe.mockResolvedValue({ thresholds: { minCritics: 20, minAudience: 500, minVotes: 1000 }, friends: null });
    const res = await me("550", "5.5.5.5");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toMatch(/cookie/i);
    expect(getPreviewPublic).not.toHaveBeenCalled();
  });
  it("errors are not cached either", async () => {
    getPreviewMe.mockRejectedValueOnce(new Error("boom"));
    const res = await me("550", "6.6.6.6");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
