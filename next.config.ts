import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Content-Security-Policy. Pages are prerendered (partial prerendering), so a per-request nonce isn't possible and inline scripts
 * (Next's own bootstrap) need 'unsafe-inline'; everything else is locked down: no plugins, no foreign scripts or frames, no
 * <base> tricks, framing of the site only by itself (other sites can't), forms and fetches only to ourselves. User text is never rendered as HTML (see
 * src/lib/validation.ts), which is the primary XSS defense; this is the second layer.
 *   images: TMDB posters/backdrops, Google profile photos (avatars) · frames: YouTube (no-cookie) trailers only
 *   fonts: next/font self-hosts Geist and Instrument Serif · sign-in: navigations to Google / Apple aren't restricted by CSP
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://image.tmdb.org https://*.googleusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src https://www.youtube-nocookie.com",
  // PWA: the service worker (/sw.js) and the web app manifest, both ours only.
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

/**
 * TEMPORARILY OFF (diagnostic, owner's iPhone): in the installed home-screen app every cross-origin load failed (TMDB images, outside links, Google
 * sign-in: "Safari cannot open the page because the address is invalid"), while the owner's other PWA (no CSP, minimal manifest) works on the same
 * phone. The CSP is the main difference, so it's disabled to test; re-enable directive by directive once the culprit is known.
 */
const CSP_ENABLED = false;

const securityHeaders = [
  ...(CSP_ENABLED ? [{ key: "Content-Security-Policy", value: csp }] : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  /* config options here */
  // PGlite loads its wasm/data files relative to its own module; don't bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
  cacheComponents: true,
  experimental: {
    // Turbopack's filesystem cache served a stale globals.css (dev and Vercel builds). Always build CSS fresh.
    turbopackFileSystemCacheForBuild: false,
    turbopackFileSystemCacheForDev: false,
  },
  // Static design mocks in public/design-lab: serve the index at /design-lab.
  async rewrites() {
    return [
      { source: "/design-lab", destination: "/design-lab/index.html" },
      { source: "/design-lab/tv", destination: "/design-lab/tv/index.html" },
      { source: "/design-review", destination: "/design-review/index.html" },
    ];
  },
  partialPrefetching: true,
  // Security headers on everything except the static design mocks (their own inline scripts and fonts).
  async headers() {
    return [
      { source: "/:path((?!design-lab|design-review).*)", headers: securityHeaders },
      // The service worker must never be served from a cache (a stale worker would never update) and needs a JavaScript type.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  // The old name of the library; Lists moved into the Library (`?new=1` still opens the new-list form).
  async redirects() {
    return [
      { source: "/watchlist", destination: "/library", permanent: false },
      { source: "/lists", has: [{ type: "query", key: "new", value: "1" }], destination: "/library?new=1#lists", permanent: false },
      { source: "/lists", destination: "/library#lists", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
