import { beforeEach, describe, expect, it, vi } from "vitest";

const getShowPreviewPublic = vi.fn();
const getPreviewMe = vi.fn();
vi.mock("@/lib/show-preview", () => ({ getShowPreviewPublic: (id: number) => getShowPreviewPublic(id) }));
vi.mock("@/lib/movie-preview", () => ({ getPreviewMe: (id: number, mt: string) => getPreviewMe(id, mt) }));

import { GET as getMe } from "./[id]/me/route";
import { GET as getPublic } from "./[id]/route";

const req = (path: string, ip = "9.9.9.9") => new Request(`http://localhost${encodeURI(path)}`, { headers: { "x-forwarded-for": ip } });
const pub = (id: string, ip?: string) => getPublic(req(`/api/show-preview/${id}`, ip), { params: Promise.resolve({ id }) } as never);
const me = (id: string, ip?: string) => getMe(req(`/api/show-preview/${id}/me`, ip), { params: Promise.resolve({ id }) } as never);

describe("GET /api/show-preview/[id]", () => {
  beforeEach(() => {
    getShowPreviewPublic.mockReset();
    getPreviewMe.mockReset();
  });

  it("rejects anything but 1–8 digits before touching the database", async () => {
    for (const [i, bad] of ["abc", "0", "-1", "1e3", "1.5", "123456789", "%20"].entries()) {
      expect((await pub(bad, `7.7.7.${i}`)).status, bad).toBe(400);
      expect((await me(bad, `8.8.8.${i}`)).status, bad).toBe(400);
    }
    expect(getShowPreviewPublic).not.toHaveBeenCalled();
    expect(getPreviewMe).not.toHaveBeenCalled();
  });

  it("public: shared and cacheable, never looks at the viewer; unknown is 404; failures are 502", async () => {
    getShowPreviewPublic.mockResolvedValue({ id: 136315, media: "tv", title: "The Bear" });
    const res = await pub("136315", "1.1.1.1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/public.*s-maxage/);
    expect(getPreviewMe).not.toHaveBeenCalled();
    getShowPreviewPublic.mockResolvedValue(null);
    expect((await pub("5", "1.1.1.2")).status).toBe(404);
    getShowPreviewPublic.mockRejectedValue(new Error("boom"));
    expect((await pub("6", "1.1.1.3")).status).toBe(502);
  });

  it("me: private, no-store, varies by cookie, asks for the TV shelves", async () => {
    getPreviewMe.mockResolvedValue({ signedIn: false, services: [], thresholds: {}, friends: null });
    const res = await me("136315", "2.2.2.2");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toBe("cookie");
    expect(getPreviewMe).toHaveBeenCalledWith(136315, "tv");
  });

  it("rate-limits per IP", async () => {
    getShowPreviewPublic.mockResolvedValue({ id: 1 });
    const statuses: number[] = [];
    for (let i = 0; i < 92; i++) statuses.push((await pub("1", "3.3.3.3")).status);
    expect(statuses[89]).toBe(200);
    expect(statuses[90]).toBe(429);
    expect((await pub("1", "4.4.4.4")).status).toBe(200);
  });
});
