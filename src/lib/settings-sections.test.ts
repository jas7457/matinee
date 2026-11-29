import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { settingsTitle } from "./page-title";
import { isSettingsSlug, sectionOfPath, SETTINGS_SECTIONS, settingsHref, settingsStatus, type SettingsStatusInput } from "./settings-sections";

const base: SettingsStatusInput = { handle: "ada", services: 3, carousel: true, homeOn: 4, homeTotal: 4, pushOn: true, shelvesVisibility: "friends" };

describe("Settings pages", () => {
  it("five sections, each with a page at /settings/<slug>", () => {
    expect(SETTINGS_SECTIONS.map((s) => s.slug)).toEqual(["account", "browsing", "home", "notifications", "privacy"]);
    for (const s of SETTINGS_SECTIONS) expect(existsSync(join("src/app/settings", s.slug, "page.tsx")), s.slug).toBe(true);
    expect(existsSync("src/app/settings/page.tsx")).toBe(true);
    expect(existsSync("src/app/settings/layout.tsx")).toBe(true);
    expect(settingsHref("privacy")).toBe("/settings/privacy");
  });

  it("which page is current: /settings is Account (desktop), a slug is itself, anything else none", () => {
    expect(sectionOfPath("/settings")).toBe("account");
    expect(sectionOfPath("/settings/")).toBe("account");
    expect(sectionOfPath("/settings/notifications")).toBe("notifications");
    expect(sectionOfPath("/settings/nope")).toBeNull();
    expect(sectionOfPath("/settings/account/x")).toBeNull();
    expect(sectionOfPath("/library")).toBeNull();
    expect(isSettingsSlug("home")).toBe(true);
    expect(isSettingsSlug("saved-views")).toBe(false);
  });

  it("titles read '<Page> · Settings · Matinee'", () => {
    expect(settingsTitle("notifications")).toBe("Notifications · Settings · Matinee");
    expect(settingsTitle("privacy")).toBe("Privacy & safety · Settings · Matinee");
    expect(settingsTitle()).toBe("Settings · Matinee");
  });

  it("one-line statuses for the phone list", () => {
    expect(settingsStatus(base)).toEqual({ account: "@ada", browsing: "3 services", home: "All sections on", notifications: "Push on", privacy: "Shelves · Friends" });
    const s = settingsStatus({ ...base, services: 1, homeOn: 2, pushOn: false, shelvesVisibility: "private" });
    expect(s.browsing).toBe("1 service");
    expect(s.home).toBe("2 of 4 sections on");
    expect(s.notifications).toBe("Push off");
    expect(s.privacy).toBe("Shelves · Only me");
    expect(settingsStatus({ ...base, services: 0 }).browsing).toBe("All services");
    expect(settingsStatus({ ...base, homeOn: 0 }).home).toBe("All sections off");
    expect(settingsStatus({ ...base, carousel: false }).home).toBe("Carousel off");
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("links into Settings", () => {
  const all = files("src").map((p) => [p, readFileSync(p, "utf8")] as const);

  it("no `/settings#…` link remains (every section has its own URL; old hash links are not redirected)", () => {
    const offenders = all.filter(([p, s]) => !p.endsWith("settings-sections.test.ts") && /\/settings#/.test(s)).map(([p]) => p);
    expect(offenders).toEqual([]);
  });

  it("every in-app link to /settings/<x> names a real page", () => {
    const bad: string[] = [];
    for (const [p, s] of all) {
      if (p.endsWith("settings-sections.test.ts")) continue;
      for (const m of s.matchAll(/["'`]\/settings\/([a-z-]+)/g)) if (!isSettingsSlug(m[1])) bad.push(`${p}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });
});
