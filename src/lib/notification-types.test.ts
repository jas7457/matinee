import { describe, expect, it } from "vitest";
import { NOTIFICATION_GROUPS, NOTIFICATION_TYPES } from "./notification-types";
import { setNotificationPrefInput } from "./tv-validation";

describe("notification settings", () => {
  it("11 types in three groups, each with a label and a one-line explanation", () => {
    expect(NOTIFICATION_GROUPS.map((g) => g.label)).toEqual(["TV", "Movies", "Friends and lists"]);
    expect(NOTIFICATION_TYPES).toHaveLength(11);
    expect(new Set(NOTIFICATION_TYPES).size).toBe(11);
    for (const g of NOTIFICATION_GROUPS) for (const i of g.items) {
      expect(i.label.length).toBeGreaterThan(3);
      expect(i.hint.length).toBeGreaterThan(10);
      expect(i.hint).not.toContain("\n");
    }
  });
  it("the series alerts are gone: not a setting, not accepted by the action", () => {
    for (const type of ["series_new_part", "series_part_arrived"]) {
      expect(NOTIFICATION_TYPES as readonly string[]).not.toContain(type);
      expect(setNotificationPrefInput.safeParse({ type, enabled: true }).success).toBe(false);
    }
  });
  it("every switch on the page is a type the action accepts (and nothing else is)", () => {
    for (const type of NOTIFICATION_TYPES) expect(setNotificationPrefInput.safeParse({ type, enabled: false }).success).toBe(true);
    expect(setNotificationPrefInput.safeParse({ type: "tv_new_episodez", enabled: true }).success).toBe(false);
    expect(setNotificationPrefInput.safeParse({ type: "tv_new_episodes", enabled: "yes" }).success).toBe(false);
  });
});
