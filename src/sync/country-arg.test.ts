import { describe, expect, it } from "vitest";
import { countryFromArgs } from "./country-arg";

describe("countryFromArgs", () => {
  it("defaults to the reference country, reads --country=XX, and refuses anything unknown", () => {
    expect(countryFromArgs([])).toBe("US");
    expect(countryFromArgs(["--force"])).toBe("US");
    expect(countryFromArgs(["--country=CA", "--force"])).toBe("CA");
    expect(countryFromArgs(["--country=ca"])).toBe("CA");
    for (const bad of ["--country=XX", "--country=", "--country", "--country=CAN"]) expect(() => countryFromArgs([bad])).toThrow(/Unknown country/);
  });
});
