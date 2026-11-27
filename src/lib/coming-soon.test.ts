import { describe, expect, it } from "vitest";
import { comingLine, homeSoonText, outLabel, soonChip, weekdayDate, weekday } from "./coming-soon";

// Mon Nov 23, 2026 (weeks run Friday to Thursday)
const today = "2026-11-23";

describe("weekday", () => {
  it("is timezone-free (0 = Sunday)", () => {
    expect(weekday("2026-11-23")).toBe(1);
    expect(weekday("2026-11-27")).toBe(5);
  });
});

describe("chips and lines", () => {
  it("poster chip: Tomorrow / In N days within the week / Fri Dec 5", () => {
    expect(soonChip("2026-11-24", today)).toBe("Tomorrow");
    expect(soonChip("2026-11-26", today)).toBe("In 3 days");
    expect(soonChip("2026-11-29", today)).toBe("In 6 days");
    expect(soonChip("2026-11-30", today)).toBe("Mon Nov 30");
    expect(soonChip("2026-12-04", today)).toBe("Fri Dec 4");
    expect(soonChip("2027-01-08", today)).toBe("Fri Jan 8, 2027");
    expect(weekdayDate("2026-12-05", today)).toBe("Sat Dec 5");
  });
  it("a date that has come: Out today / Out Nov 24 · arriving on services (never a guessed date)", () => {
    expect(soonChip("2026-11-23", today)).toBe("Out today");
    expect(soonChip("2026-11-20", today)).toBe("Out Nov 20");
    expect(outLabel("2026-11-23", today, "home")).toBe("Out today");
    expect(outLabel("2026-11-20", today, "home")).toBe("Out Nov 20 · arriving on services");
    expect(outLabel("2026-11-20", today, "theaters")).toBe("Out Nov 20 · arriving in theaters");
    expect(outLabel("2026-11-20", today, "home", true)).toBe("Out Nov 20");
  });
  it("service and digital lines never carry a guessed date", () => {
    expect(homeSoonText("2026-12-05", "Netflix", today)).toBe("On Netflix · Dec 5");
    expect(homeSoonText("2026-12-09", null, today)).toBe("Digital · Dec 9");
    expect(comingLine("theaters", "2026-12-05", null, today)).toBe("In theaters Dec 5");
    expect(comingLine("home", "2026-12-12", "Netflix", today)).toBe("On Netflix Dec 12");
    expect(comingLine("home", "2026-12-09", null, today)).toBe("Digital Dec 9");
    expect(comingLine("theaters", "2027-01-08", null, today)).toBe("In theaters Jan 8, 2027");
  });
});
