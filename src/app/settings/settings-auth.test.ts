import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Static scan: every Settings page (and the /settings list) sends a signed-out visitor to sign-in, coming back to that page. */
const root = __dirname;
const pages = [
  { route: "/settings", file: join(root, "page.tsx") },
  ...readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "page.tsx")))
    .map((d) => ({ route: `/settings/${d.name}`, file: join(root, d.name, "page.tsx") })),
];

/** The sign-in guards: the shared helper, or an explicit redirect to sign-in. */
const guard = (route: string) => [`requireSettingsUser("${route}")`, `requireSettingsUser(path)`, `redirect("/sign-in?next=${route}")`];

describe("every settings page requires sign-in", () => {
  it("finds the five section pages plus the list", () => {
    expect(pages.map((p) => p.route).sort()).toEqual(["/settings", "/settings/account", "/settings/browsing", "/settings/home", "/settings/notifications", "/settings/privacy"]);
  });
  for (const { route, file } of pages) {
    it(`${route} is guarded`, () => {
      const src = readFileSync(file, "utf8");
      let ok = guard(route).some((g) => src.includes(g));
      // Account renders AccountSection with its own path; that component must itself call the guard with that path.
      if (!ok && src.includes(`<AccountSection path="${route}"`)) ok = readFileSync(join(root, "account-section.tsx"), "utf8").includes("await requireSettingsUser(path)");
      expect(ok, `${route} must call requireSettingsUser("${route}") or redirect to /sign-in?next=${route}`).toBe(true);
    });
  }
  it("the shared guard redirects to sign-in with the path", () => {
    const src = readFileSync(join(root, "_shared.tsx"), "utf8");
    expect(src).toMatch(/if \(!user\) redirect\(`\/sign-in\?next=\$\{path\}`\)/);
  });
});
