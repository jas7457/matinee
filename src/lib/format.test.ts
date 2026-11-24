import { describe, expect, it } from "vitest";
import { addDays, agoLabel, audienceIsBucketed, daysBetween, fmtCompact, fmtCount, fmtShort, homeChip, releaseCells, releaseTimeline, todayUS, usDay } from "./format";

describe("count formatting", () => {
  it("compact: exact under 1,000, then K / M", () => {
    expect(fmtCompact(6)).toBe("6");
    expect(fmtCompact(516)).toBe("516");
    expect(fmtCompact(2230)).toBe("2.2K");
    expect(fmtCompact(28132)).toBe("28K");
    expect(fmtCompact(607539)).toBe("607K");
    expect(fmtCompact(1250000)).toBe("1.2M");
    expect(fmtCompact(25000, true)).toBe("25K+");
    expect(fmtCompact(50, true)).toBe("50+");
  });
  it("audience counts of 50+ are buckets", () => {
    expect(audienceIsBucketed(26)).toBe(false);
    expect(audienceIsBucketed(50)).toBe(true);
    expect(fmtCount(25000, "rating", true)).toBe("25,000+ ratings");
    expect(fmtCount(1, "review")).toBe("1 review");
  });
});

describe("date helpers", () => {
  it("daysBetween / addDays are whole days across month, year and DST boundaries", () => {
    expect(daysBetween("2026-02-27", "2026-03-02")).toBe(3);
    expect(daysBetween("2025-12-30", "2026-01-02")).toBe(3);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2); // US DST starts Mar 8
    expect(addDays("2026-03-02", -7)).toBe("2026-02-23");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
  });
  it("today is the US Eastern date", () => {
    expect(todayUS(new Date("2026-07-01T02:30:00Z"))).toBe("2026-06-30"); // still evening in New York
    expect(todayUS(new Date("2026-07-01T14:00:00Z"))).toBe("2026-07-01");
  });
  it("fmtShort drops the current year only", () => {
    expect(fmtShort("2026-11-20", "2026-05-01")).toBe("Nov 20");
    expect(fmtShort("2025-11-20", "2026-05-01")).toBe("Nov 20, 2025");
    expect(fmtShort(null)).toBe("—");
  });
});

describe("homeChip", () => {
  const today = "2026-05-10";
  it("reads Today / Yesterday / N days ago for the last week", () => {
    expect(homeChip("2026-05-10", today)).toEqual({ label: "Today", recent: true });
    expect(homeChip("2026-05-09", today)).toEqual({ label: "Yesterday", recent: true });
    expect(homeChip("2026-05-08", today)).toEqual({ label: "2 days ago", recent: true });
    expect(homeChip("2026-05-04", today)).toEqual({ label: "6 days ago", recent: true });
    expect(homeChip("2026-05-03", today)).toEqual({ label: "7 days ago", recent: true });
  });
  it("falls back to the date after a week", () => {
    expect(homeChip("2026-05-02", today)).toEqual({ label: "May 2", recent: false });
    expect(homeChip("2026-01-15", today)).toEqual({ label: "Jan 15", recent: false });
    expect(homeChip("2025-12-31", today)).toEqual({ label: "Dec 31, 2025", recent: false });
  });
  it("handles future and missing dates", () => {
    expect(homeChip("2026-05-11", today)).toEqual({ label: "Tomorrow", recent: false });
    expect(homeChip("2026-06-01", today)).toEqual({ label: "Jun 1", recent: false });
    expect(homeChip(null, today).label).toBe("Date TBA");
  });
});

describe("releaseTimeline", () => {
  it("counts the days between theatrical and home", () => {
    expect(releaseTimeline("2026-01-10", "2026-03-10")).toEqual({ kind: "both", theatrical: "2026-01-10", home: "2026-03-10", days: 59 });
  });
  it("handles streaming-only, same-day and missing", () => {
    expect(releaseTimeline(null, "2026-03-10")).toEqual({ kind: "home-only", home: "2026-03-10" });
    expect(releaseTimeline("2026-03-10", "2026-03-10").kind).toBe("same-day");
    expect(releaseTimeline("2026-03-12", "2026-03-10").kind).toBe("same-day");
    expect(releaseTimeline("2026-03-12", null)).toEqual({ kind: "none" });
  });
});

describe("release cells", () => {
  it("always In theaters, then At home", () => {
    const both = releaseCells(releaseTimeline("2026-07-17", "2026-11-17"));
    expect(both.cells.map((c) => c.label)).toEqual(["In theaters", "At home"]);
    expect(both.note).toBe("123 days later");
    // same day, and home before theaters: same order, honest note
    const same = releaseCells(releaseTimeline("2026-05-01", "2026-05-01"));
    expect(same.cells.map((c) => c.label)).toEqual(["In theaters", "At home"]);
    expect(same.note).toBe("Same day");
    const early = releaseCells(releaseTimeline("2026-05-03", "2026-05-01"));
    expect(early.cells.map((c) => c.label)).toEqual(["In theaters", "At home"]);
    expect(early.note).toBe("2 days before theaters");
  });
  it("streaming-only and unknown", () => {
    expect(releaseCells(releaseTimeline(null, "2026-05-01"))).toEqual({ cells: [{ label: "At home", date: "2026-05-01" }], note: "Straight to streaming" });
    expect(releaseCells(releaseTimeline("2026-05-01", null))).toEqual({ cells: [], note: null });
  });
});

describe("US-day labels for instants (notifications)", () => {
  it("an evening in New York is still today, not tomorrow (UTC says tomorrow)", () => {
    const created = new Date("2026-11-21T02:30:00Z"); // 9:30 pm on Nov 20 in New York
    const now = new Date("2026-11-21T03:10:00Z"); // 10:10 pm on Nov 20
    expect(usDay(created)).toBe("2026-11-20");
    expect(agoLabel(created, now)).toBe("Today");
    expect(created.toISOString().slice(0, 10)).toBe("2026-11-21"); // the old formatting
  });
  it("yesterday, days ago and dates follow the US calendar", () => {
    const now = new Date("2026-11-21T15:00:00Z");
    expect(agoLabel(new Date("2026-11-20T23:00:00Z"), now)).toBe("Yesterday");
    expect(agoLabel(new Date("2026-11-18T15:00:00Z"), now)).toBe("3 days ago");
    expect(agoLabel(new Date("2026-10-01T15:00:00Z"), now)).toBe("Oct 1");
  });
});
