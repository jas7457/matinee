import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import manifest from "./manifest";

const png = (path: string) => {
  const b = readFileSync(`public${path}`);
  expect(b.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a"); // a real PNG
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

describe("web app manifest", () => {
  const m = manifest();
  it("is an installable standalone app with Midnight colours", () => {
    expect(m).toMatchObject({ name: "Matinee", short_name: "Matinee", display: "standalone", background_color: "#090d20", theme_color: "#090d20" });
    expect(m.start_url).toBe("/");
    // minimal on purpose (see manifest.ts): no id / scope / shortcuts
    expect(m).not.toHaveProperty("id");
    expect(m).not.toHaveProperty("scope");
    expect(m).not.toHaveProperty("shortcuts");
  });
  it("has 192, 512 and a maskable 512 icon, and every icon file exists with the size it claims", () => {
    const purposes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(purposes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const i of m.icons ?? []) {
      const { w, h } = png(i.src);
      expect(`${w}x${h}`).toBe(i.sizes);
    }
  });
  it("the other icons exist: apple-touch-icon 180, badge, favicon, source SVG; the service worker and offline page are shipped", () => {
    expect(png("/apple-touch-icon.png")).toEqual({ w: 180, h: 180 });
    expect(png("/icons/badge-96.png")).toEqual({ w: 96, h: 96 });
    expect(readFileSync("src/app/favicon.ico").readUInt16LE(2)).toBe(1); // an ICO
    expect(readFileSync("public/icons/icon.svg", "utf8")).toContain("<svg");
    for (const f of ["public/sw.js", "public/offline.html"]) expect(statSync(f).size, f).toBeGreaterThan(100);
    expect(existsSync("scripts/make-icons.ts")).toBe(true);
  });
});

describe("headers", () => {
  it("serves /sw.js uncached as JavaScript, and the CSP allows our own worker and manifest only", async () => {
    const rules = await nextConfig.headers!();
    const sw = rules.find((r) => r.source === "/sw.js")!;
    const h = Object.fromEntries(sw.headers.map((x) => [x.key, x.value]));
    expect(h["Content-Type"]).toMatch(/^application\/javascript/);
    expect(h["Cache-Control"]).toMatch(/no-cache/);
    expect(h["Service-Worker-Allowed"]).toBe("/");
    const all = rules.find((r) => r.source.startsWith("/:path"))!;
    const csp = all.headers.find((x) => x.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("connect-src 'self'"); // the worker's re-subscribe POST is same-origin
  });
});

describe("installed iPhone app mode", () => {
  it("the home-screen name, manifest and icons are written into <head> directly (not via metadata, which streams into <body> on dynamic pages)", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const head = layout.slice(layout.indexOf("function InstallHead"), layout.indexOf("export default function RootLayout"));
    for (const t of ['rel="manifest"', 'name="apple-mobile-web-app-title" content="Matinee"', 'rel="apple-touch-icon"']) expect(head).toContain(t);
    expect(layout).toMatch(/<head>\s*<InstallHead \/>/);
    expect(layout).not.toMatch(/appleWebApp:/);
  });
  it("never emits the legacy apple-mobile-web-app-capable tag (old web-clip mode hands every outside link to the default browser)", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).not.toMatch(/["']apple-mobile-web-app-capable["']\s*:/);
  });
});
