import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("redirects", () => {
  it("/lists goes to the Library's Lists section (and ?new=1 keeps opening the form); /watchlist still goes to /library", async () => {
    const r = await nextConfig.redirects!();
    expect(r).toContainEqual({ source: "/lists", destination: "/library#lists", permanent: false });
    expect(r).toContainEqual({ source: "/lists", has: [{ type: "query", key: "new", value: "1" }], destination: "/library?new=1#lists", permanent: false });
    expect(r).toContainEqual({ source: "/watchlist", destination: "/library", permanent: false });
    // The `?new=1` rule must come first or it would never match.
    expect(r.findIndex((x) => "has" in x && x.source === "/lists")).toBeLessThan(r.findIndex((x) => !("has" in x) && x.source === "/lists"));
  });
});
