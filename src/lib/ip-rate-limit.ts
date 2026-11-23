/**
 * Small in-memory sliding-window limiter, keyed by client IP. It is per server instance (serverless instances don't share memory),
 * so it is a best-effort brake on abuse of the public search route and on-demand movie fetching, not an exact quota. Upstream
 * calls are protected separately (cached search responses; the MDBList page-view budget).
 */
export type Limiter = { hit(key: string, now?: number): boolean };

export function createLimiter(limit: number, windowMs: number, maxKeys = 5000): Limiter {
  const hits = new Map<string, number[]>();
  return {
    /** Count one request; false when `key` is over the limit for the window. */
    hit(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      const ok = recent.length < limit;
      if (ok) recent.push(now);
      hits.delete(key); // re-insert so the oldest keys come first
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        for (const k of hits.keys()) {
          hits.delete(k);
          if (hits.size <= maxKeys * 0.9) break;
        }
      }
      return ok;
    },
  };
}

/** The caller's IP from the proxy headers (Vercel sets x-forwarded-for / x-real-ip), or "unknown". */
export function clientIp(h: { get(name: string): string | null }): string {
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip")?.trim() || "unknown";
  return ip.slice(0, 64);
}
