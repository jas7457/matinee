import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { SETTINGS_SECTIONS, settingsStatus } from "@/lib/settings-sections";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/app/account-actions", () => ({ saveSettings: save, deleteAccount: vi.fn(), checkHandleAction: vi.fn() }));
let path = "/settings";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => path }));

import { AccountForm } from "./account-form";
import { BrowsingForm } from "./browsing-form";
import { PrivacyForm } from "./privacy-form";
import { SettingsBackLink, SettingsSidebar } from "./settings-nav";
import { SettingsList } from "./settings-list";
import { SettingsHead } from "./settings-save";

const options = {
  services: [{ key: "netflix", name: "Netflix", logoPath: null, isFeatured: true, brandColor: null }],
  languages: [{ code: "en", count: 10 }],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any;

describe("each Settings page renders its own sections", () => {
  it("Account: Profile, then Delete account at the bottom; nothing from other pages", () => {
    const m = renderToStaticMarkup(<AccountForm title="Account" initial={{ name: "Ada", handle: "ada" }} email="a@x.test" image={null} />);
    expect(m).toContain("Profile");
    expect(m).toContain("Delete account");
    expect(m.indexOf("Profile")).toBeLessThan(m.indexOf("Delete account"));
    for (const other of ["My services", "Original language", "Who can see my shelves", "Blocked users"]) expect(m).not.toContain(other);
  });

  it("Browsing: My services, Original language, Released, score minimums; no profile or privacy", () => {
    const m = renderToStaticMarkup(<BrowsingForm title="Browsing" initial={{ services: ["netflix"], languages: ["en"], released: "all", minCritics: 20, minAudience: 500, minVotes: 1000, hideRatings: false }} options={options} />);
    for (const t of ["My services", "Original language", "Released", "Hide titles with fewer reviews than", "Save changes"]) expect(m).toContain(t);
    for (const other of ["Display name", "Who can see my shelves", "Delete account"]) expect(m).not.toContain(other);
  });

  it("Privacy: the three visibility choices", () => {
    const m = renderToStaticMarkup(<PrivacyForm title="Privacy & safety" initial={{ shelvesVisibility: "friends", friendsVisibility: "friends", defaultReviewVisibility: "friends" }} />);
    for (const t of ["Who can see my shelves and ratings", "Who can see my friends list", "Default review visibility"]) expect(m).toContain(t);
    expect(m).not.toContain("My services");
  });
});

describe("Save changes button (title row)", () => {
  const html = (m: string) => m.replace(/&amp;/g, "&");
  const button = (m: string) => m.match(/<button[^>]*data-testid="settings-save"[^>]*>/)?.[0] ?? "";
  const head = (over: Partial<{ dirty: boolean; pending: boolean; saved: "idle" | "saved" | "error"; errors: Record<string, string> }>) =>
    renderToStaticMarkup(
      <SettingsHead
        title="Browsing"
        formId="settings-browsing"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        save={{ dirty: false, pending: false, saved: "idle", errors: {}, setErrors() {}, onSubmit() {}, ...over } as any}
      />,
    );

  it("is in the title row, after the H1, and submits the form by id", () => {
    const m = head({});
    expect(m.indexOf("<h1")).toBeGreaterThan(-1);
    expect(m.indexOf("<h1")).toBeLessThan(m.indexOf("settings-save"));
    expect(button(m)).toContain('form="settings-browsing"');
    expect(button(m)).toContain('type="submit"');
    expect(m).toContain("Save changes");
  });

  it("is aria-disabled (never `disabled`: it keeps focus) until something changed, enabled when dirty, aria-disabled while saving", () => {
    const clean = head({ dirty: false });
    expect(button(clean)).toContain('aria-disabled="true"');
    expect(button(clean)).not.toMatch(/\sdisabled(=|\s|>)/);
    expect(button(clean)).toContain('aria-describedby="settings-browsing-save-hint"');
    expect(clean).toMatch(/id="settings-browsing-save-hint"[^>]*>No changes to save</);
    const dirty = head({ dirty: true });
    expect(button(dirty)).not.toContain("aria-disabled=");
    expect(button(dirty)).not.toContain("aria-describedby");
    expect(dirty).not.toContain("No changes to save");
    const saving = head({ dirty: true, pending: true });
    expect(button(saving)).toContain('aria-disabled="true"');
    expect(saving).toContain("Saving…");
  });

  it("is a 44px touch target of one fixed width in every state, and the title row never wraps (the button stays on the right)", () => {
    for (const m of [head({}), head({ dirty: true }), head({ dirty: true, pending: true }), head({ saved: "saved" })]) {
      expect(button(m)).toContain("w-[144px]");
      expect(button(m)).toContain("shrink-0");
      expect(button(m)).not.toMatch(/\bh-10\b/);
    }
    const m = head({});
    expect(m).toContain("flex-nowrap");
    expect(m).not.toContain("flex-wrap");
    expect(m).toMatch(/<h1[^>]*min-w-0 flex-1 text-balance[^>]*text-\[22px\]/);
  });

  it("shows a Saved check after a save, with a polite status for screen readers; errors are in an alert region", () => {
    const m = head({ saved: "saved" });
    expect(button(m)).toContain('aria-disabled="true"');
    expect(m).toContain("Saved");
    expect(m).toMatch(/role="status"[^>]*>Saved\./);
    const err = head({ dirty: true, saved: "error", errors: { form: "Couldn’t save." } });
    expect(html(err)).toMatch(/role="alert"[^>]*><p[^>]*>Couldn’t save\./);
    expect(head({})).not.toContain("empty:hidden"); // an alert region must stay rendered to be announced
  });

  it("the forms no longer render a bottom save bar, and each renders the button in its title row", () => {
    const m = renderToStaticMarkup(<PrivacyForm title="Privacy & safety" initial={{ shelvesVisibility: "friends", friendsVisibility: "friends", defaultReviewVisibility: "friends" }} />);
    expect(html(m).indexOf("Privacy & safety")).toBeLessThan(m.indexOf("settings-save"));
    expect(m.indexOf("settings-save")).toBeLessThan(m.indexOf("<form"));
    expect(m.match(/Save changes/g)).toHaveLength(1);
    expect(button(m)).toContain('aria-disabled="true"'); // clean on first render
    expect(m).not.toContain("above-bottom-bar");
  });
});

describe("navigation", () => {
  const status = { handle: "ada", services: 3, carousel: true, homeOn: 4, homeTotal: 4, pushOn: true, shelvesVisibility: "friends" as const };

  it("the phone list has a row per page with its status and a link to /settings/<slug>; it is hidden from 701px", () => {
    const m = renderToStaticMarkup(<SettingsList status={status} />);
    for (const s of SETTINGS_SECTIONS) {
      expect(m).toContain(`href="/settings/${s.slug}"`);
      expect(m).toContain(s.title.replace("&", "&amp;"));
    }
    expect(m).toContain("3 services");
    expect(m).toContain("Push on");
    expect(m).toContain("wide:hidden");
  });

  it("the sidebar lists the five pages, highlights the current one, and is hidden on phones", () => {
    path = "/settings/notifications";
    const m = renderToStaticMarkup(<SettingsSidebar />);
    for (const s of SETTINGS_SECTIONS) expect(m).toContain(`href="/settings/${s.slug}"`);
    expect(m.match(/aria-current="page"/g)).toHaveLength(1);
    expect(m).toMatch(/aria-current="page"[^>]*>[\s\S]*?Notifications/);
    expect(m).toContain("phone:hidden");
    path = "/settings";
    expect(renderToStaticMarkup(<SettingsSidebar />)).toMatch(/href="\/settings\/account"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/settings\/account"/);
  });

  it("‹ Settings back link: on section pages (phones only), not on the list", () => {
    path = "/settings/privacy";
    const m = renderToStaticMarkup(<SettingsBackLink />);
    expect(m).toContain('href="/settings"');
    expect(m).toContain("Settings");
    expect(m).toContain("wide:hidden"); // phones only
    expect(m).toContain("standalone:hidden"); // the installed app has the header's ‹ Back
    path = "/settings";
    expect(renderToStaticMarkup(<SettingsBackLink />)).toBe("");
  });

  it("phone / wide are exact complements at 700px (no pixel where both or neither show), standalone is display-mode", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("@custom-variant phone (@media (width <= 700px));");
    expect(css).toContain("@custom-variant wide (@media (width > 700px));");
    expect(css).toContain("@custom-variant standalone (@media (display-mode: standalone));");
    // Settings never mixes Tailwind's off-by-one max-[700px] / min-[701px] pair.
    for (const f of ["src/app/settings/page.tsx", "src/app/settings/layout.tsx", "src/components/account/settings-nav.tsx", "src/components/account/settings-list.tsx"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/max-\[700px\]:hidden|min-\[701px\]:hidden/);
    }
  });

  it("a failing status lookup leaves a plain label, not a crash", () => {
    const lines = settingsStatus({ ...status, handle: null, shelvesVisibility: null });
    expect(lines.account).toBe("Name, @username, photo");
    expect(lines.privacy).toBe("Shelves, friends, blocked");
  });
});
