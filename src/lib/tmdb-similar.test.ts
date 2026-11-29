import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));

import { fetchRelatedIds } from "./tmdb-similar";

const res = (ids: number[]) => ({ ok: true, json: async () => ({ results: ids.map((id) => ({ id })) }) });

describe("fetchRelatedIds (runs inside `use cache`: a throw means nothing is cached)", () => {
  it("returns recommended + similar, each call with a timeout signal", async () => {
    const signals: unknown[] = [];
    const f = (async (url: string, init?: { signal?: AbortSignal }) => {
      signals.push(init?.signal);
      return res(String(url).includes("recommendations") ? [1, 2] : [3]);
    }) as unknown as typeof fetch;
    expect(await fetchRelatedIds(9, "t", f)).toEqual({ recommended: [1, 2], similar: [3] });
    expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
  });

  it("throws when either call fails, instead of returning a half answer", async () => {
    const bad = (async (url: string) => (String(url).includes("similar") ? { ok: false, status: 429 } : res([1]))) as unknown as typeof fetch;
    await expect(fetchRelatedIds(9, "t", bad)).rejects.toThrow(/429/);
    await expect(fetchRelatedIds(9, "t", (async () => { throw new Error("timeout"); }) as unknown as typeof fetch)).rejects.toThrow("timeout");
  });
});
