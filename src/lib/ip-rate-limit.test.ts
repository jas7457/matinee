import { describe, expect, it } from "vitest";
import { clientIp, createLimiter } from "./ip-rate-limit";

describe("createLimiter", () => {
  it("allows `limit` hits per window per key, then blocks, then recovers", () => {
    const l = createLimiter(3, 1000);
    expect([1, 2, 3, 4].map(() => l.hit("a", 0))).toEqual([true, true, true, false]);
    expect(l.hit("b", 0)).toBe(true); // other keys are independent
    expect(l.hit("a", 999)).toBe(false);
    expect(l.hit("a", 1001)).toBe(true);
  });
  it("forgets old keys beyond maxKeys", () => {
    const l = createLimiter(1, 1000, 10);
    for (let i = 0; i < 100; i++) l.hit(`k${i}`, 0);
    expect(l.hit("k99", 1)).toBe(false); // newest key kept
  });
});

describe("clientIp", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
  it("prefers the first forwarded address", () => {
    expect(clientIp(h({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(h({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(h({}))).toBe("unknown");
  });
});
