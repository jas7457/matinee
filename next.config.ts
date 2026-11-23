import type { NextConfig } from "next";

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
      { source: "/design-review", destination: "/design-review/index.html" },
    ];
  },
  partialPrefetching: true,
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
