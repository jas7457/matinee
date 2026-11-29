import { describe, expect, it } from "vitest";
import { CONFIRM_FAILED, settle } from "./dialog";

describe("ConfirmDialog's action runner", () => {
  it("passes an error message through and null when done", async () => {
    expect(await settle(async () => null)).toBeNull();
    expect(await settle(async () => "Nope")).toBe("Nope");
  });
  it("turns a throw (network down, server error) into a generic message instead of leaving the dialog busy", async () => {
    expect(await settle(async () => { throw new Error("fetch failed: secret internals"); })).toBe(CONFIRM_FAILED);
    expect(await settle(() => { throw new Error("sync throw"); })).toBe(CONFIRM_FAILED);
  });
});
