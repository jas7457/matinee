import { describe, expect, it } from "vitest";
import {
  mergeParts, orderParts, parseCollection, partChip, partNumber, seenCount, seriesName, seriesPhrase, seriesTitle,
} from "./collections";

const raw = {
  id: 986072,
  name: "Becky Collection",
  poster_path: "/p.jpg",
  backdrop_path: "/b.jpg",
  parts: [
    { id: 1642568, title: "The Last Temptation of Becky", release_date: "2026-11-04", poster_path: "/c.jpg" },
    { id: 2, title: "Becky", release_date: "2020-06-05", poster_path: "/a.jpg" },
    { id: 3, title: "The Wrath of Becky", release_date: "2023-05-26", poster_path: null },
  ],
};

describe("parseCollection", () => {
  it("keeps what we need and nothing else", () => {
    const c = parseCollection(raw)!;
    expect(c).toMatchObject({ id: 986072, name: "Becky Collection", posterPath: "/p.jpg", backdropPath: "/b.jpg" });
    expect(c.parts).toHaveLength(3);
    expect(c.parts[0]).toEqual({ id: 1642568, title: "The Last Temptation of Becky", date: "2026-11-04", poster: "/c.jpg" });
  });
  it("drops junk: no id / title, adult, duplicates; bad dates become undated", () => {
    const c = parseCollection({
      id: 1, name: " X Collection ",
      parts: [{ id: 5, title: "  ", release_date: "2020-01-01" }, { id: "6", title: "n" }, { id: 7, title: "Adult", adult: true }, { id: 8, title: "A", release_date: "" }, { id: 8, title: "A again" }, { id: 9, title: "B", release_date: "soon" }, null],
    })!;
    expect(c.name).toBe("X Collection");
    expect(c.parts.map((p) => [p.id, p.date])).toEqual([[8, null], [9, null]]);
  });
  it("is null for something that isn't a collection", () => {
    expect(parseCollection({})).toBeNull();
    expect(parseCollection({ id: 1, name: "  " })).toBeNull();
    expect(parseCollection({ id: 1, name: "Z" })!.parts).toEqual([]);
  });
});

describe("order, Part N and seen count", () => {
  const parts = [
    { id: 30, date: null },
    { id: 20, date: "2023-05-26" },
    { id: 10, date: "2020-06-05" },
    { id: 40, date: "2026-11-04" },
    { id: 15, date: "2023-05-26" }, // same day as 20: by id
    { id: 31, date: null },
  ];
  it("release order, undated last", () => {
    expect(orderParts(parts).map((p) => p.id)).toEqual([10, 15, 20, 40, 30, 31]);
    expect(parts[0].id).toBe(30); // not mutated
  });
  it("Part N follows release order (undated last)", () => {
    expect(partNumber(parts, 10)).toBe(1);
    expect(partNumber(parts, 40)).toBe(4);
    expect(partNumber(parts, 30)).toBe(5);
    expect(partNumber(parts, 31)).toBe(6);
    expect(partNumber(parts, 999)).toBeNull();
  });
  it("counts the watched parts of this series only", () => {
    expect(seenCount(parts, [10, 20, 999])).toBe(2);
    expect(seenCount(parts, new Set([40]))).toBe(1);
    expect(seenCount(parts, [])).toBe(0);
  });
});

describe("series names", () => {
  it("strips Collection and reads well", () => {
    expect(seriesName("Becky Collection")).toBe("Becky");
    expect(seriesName("Mission: Impossible Collection")).toBe("Mission: Impossible");
    expect(seriesName("Collection")).toBe("Collection");
    expect(seriesPhrase("Becky Collection")).toBe("the Becky series");
    expect(seriesPhrase("The Hunger Games Collection")).toBe("the Hunger Games series");
    expect(seriesTitle("Becky Collection")).toBe("The Becky series");
    expect(seriesTitle("The Hunger Games Collection")).toBe("The Hunger Games series");
  });
});

describe("mergeParts (seenAt)", () => {
  const today = "2026-06-01";
  const next = [
    { id: 1, title: "One", date: "2020-06-05", poster: null },
    { id: 2, title: "Two", date: "2026-05-20", poster: null },
    { id: 3, title: "Three", date: "2026-11-04", poster: null },
  ];

  it("the first storing is the baseline: nothing is 'seen' later", () => {
    const first = mergeParts(null, next, today);
    expect(first.every((p) => p.seenAt === null)).toBe(true);
  });
  it("a refresh keeps seenAt and stamps only parts that are new to the collection", () => {
    const first = mergeParts(null, next, "2026-05-01");
    const later = mergeParts(first, [...next, { id: 4, title: "Four", date: "2027-01-01", poster: null }], today);
    expect(later.map((p) => p.seenAt)).toEqual([null, null, null, today]);
    // and once stamped, it keeps its day on the next refresh
    expect(mergeParts(later, next.concat({ id: 4, title: "Four", date: "2027-01-01", poster: null }), "2026-06-09").find((p) => p.id === 4)!.seenAt).toBe(today);
  });
});

describe("part chips", () => {
  const today = "2026-06-01";
  it("chips", () => {
    expect(partChip("2026-11-04", today)).toBe("Coming Nov 4");
    expect(partChip("2020-06-05", today)).toBe("2020");
    expect(partChip(null, today)).toBe("Date TBA");
  });
});
