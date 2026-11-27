import { describe, expect, it } from "vitest";
import { shouldDismiss } from "./sheet";

describe("shouldDismiss", () => {
  it("closes after a long slow pull", () => {
    expect(shouldDismiss(140, 900)).toBe(true);
    expect(shouldDismiss(110, 5000)).toBe(true);
  });
  it("springs back after a short slow pull", () => {
    expect(shouldDismiss(60, 800)).toBe(false);
    expect(shouldDismiss(0, 300)).toBe(false);
  });
  it("closes on a quick flick, even a short one", () => {
    expect(shouldDismiss(50, 60)).toBe(true);
  });
  it("ignores a tiny twitch and bad timing", () => {
    expect(shouldDismiss(10, 5)).toBe(false);
    expect(shouldDismiss(60, 0)).toBe(false);
  });
});
