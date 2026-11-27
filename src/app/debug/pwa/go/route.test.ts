import { describe, expect, it } from "vitest";
import { GET } from "./route";
import { metadata } from "../page";

describe("/debug/pwa/go", () => {
  it("is a 302 to the fixed example.com address, uncached and unindexed", () => {
    const res = GET();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
  });
  it("takes no input (not an open redirect)", () => {
    expect(GET.length).toBe(0);
  });
});

describe("/debug/pwa page", () => {
  it("is noindex", () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });
});
