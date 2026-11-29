import { describe, expect, it } from "vitest";
import { ALL_ON, changedKeys, cleanKeys, revertKeys, parseSectionsCookie, resolveSections, SECTION_KEYS, SECTIONS, serializeSectionsCookie, STORED_KEYS, storedFromPrefs, wantedSections } from "./home-sections";

describe("home sections: choices", () => {
  it("nothing stored = the built-in default: everything on", () => {
    expect(resolveSections(null)).toEqual(ALL_ON);
    expect(resolveSections(undefined)).toEqual(ALL_ON);
    expect(storedFromPrefs(ALL_ON)).toBeNull();
  });

  it("stored keys are the ENABLED ones: [] is everything off, unknown keys are ignored", () => {
    expect(resolveSections([])).toEqual({ carousel: false, trending: false, popular: false, because: false, friends: false });
    expect(resolveSections(["carousel", "trending", "nope"])).toEqual({ carousel: true, trending: true, popular: false, because: false, friends: false });
    expect(cleanKeys(["friends", "friends", "carousel", "x", "trending"])).toEqual(["carousel", "trending", "friends"]);
  });

  it("round trip: switches → stored → switches; all on is stored as null so the default can change later", () => {
    const p = { ...ALL_ON, popular: false };
    expect(storedFromPrefs(p)).toEqual(["carousel", "trending", "because", "friends"]);
    expect(resolveSections(storedFromPrefs(p))).toEqual(p);
    expect(storedFromPrefs({ ...ALL_ON, carousel: false })).toEqual(["trending", "popular", "because", "friends"]);
  });

  it("wanted sections: none when the carousel is off; personal ones only for a signed-in visitor; canonical order", () => {
    expect(wantedSections(ALL_ON, true)).toEqual([...SECTION_KEYS]);
    expect(wantedSections(ALL_ON, false)).toEqual(["trending", "popular"]);
    expect(wantedSections({ ...ALL_ON, carousel: false }, true)).toEqual([]);
    expect(wantedSections({ ...ALL_ON, trending: false }, false)).toEqual(["popular"]);
    expect(wantedSections({ ...ALL_ON, trending: false, popular: false }, false)).toEqual([]);
    expect(SECTION_KEYS.filter((k) => SECTIONS[k].personal)).toEqual(["because", "friends"]);
  });
});

describe("home sections: the signed-out cookie", () => {
  it("parses the enabled keys; empty / garbage = default; '-' = everything off", () => {
    expect(parseSectionsCookie(undefined)).toBeNull();
    expect(parseSectionsCookie("")).toBeNull();
    expect(parseSectionsCookie("garbage,more")).toBeNull();
    expect(parseSectionsCookie("-")).toEqual([]);
    expect(parseSectionsCookie("trending,popular,<script>")).toEqual(["trending", "popular"]);
    expect(parseSectionsCookie("x".repeat(5000))).toBeNull();
  });

  it("serializes and parses back (null = no cookie)", () => {
    for (const keys of [["carousel", "trending"], ["popular"], [], [...STORED_KEYS]] as const) {
      expect(parseSectionsCookie(serializeSectionsCookie(keys))).toEqual(keys);
    }
    expect(serializeSectionsCookie(null)).toBe("");
  });
});

describe("a failed save puts back only what it changed", () => {
  it("changedKeys: the switches that differ", () => {
    expect(changedKeys(ALL_ON, { ...ALL_ON, popular: false, friends: false })).toEqual(["popular", "friends"]);
    expect(changedKeys(ALL_ON, ALL_ON)).toEqual([]);
  });

  it("revertKeys restores the failed save's keys on top of the CURRENT state, keeping anything flipped meanwhile", () => {
    const before = ALL_ON;
    const failed = { ...ALL_ON, popular: false }; // the save that fails: popular off
    const now = { ...failed, trending: false }; // meanwhile something else was flipped
    expect(revertKeys(now, before, changedKeys(before, failed))).toEqual({ ...ALL_ON, trending: false });
  });

  it("no keys = nothing changes; it never mutates its input", () => {
    const now = { ...ALL_ON, friends: false };
    expect(revertKeys(now, ALL_ON, [])).toEqual(now);
    revertKeys(now, ALL_ON, ["friends"]);
    expect(now.friends).toBe(false);
  });
});
