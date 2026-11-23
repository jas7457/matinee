/**
 * Which sign-in methods are configured, from env vars only (no imports, safe for server and client-free code).
 * Nothing is configured → accounts are off: no sign-in button, no session lookups, everything works signed out.
 */
export type ProviderId = "google" | "apple";

type Env = Record<string, string | undefined>;

export function appleSecretMode(env: Env = process.env): "generate" | "static" | null {
  if (!env.APPLE_CLIENT_ID) return null;
  if (env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY) return "generate";
  if (env.APPLE_CLIENT_SECRET) return "static";
  return null;
}

/** Providers that have all their credentials. Requires BETTER_AUTH_SECRET: sessions can't be signed without it. */
export function configuredProviders(env: Env = process.env): ProviderId[] {
  if (!env.BETTER_AUTH_SECRET) return [];
  const out: ProviderId[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) out.push("google");
  if (appleSecretMode(env)) out.push("apple");
  return out;
}

export const authEnabled = (env: Env = process.env) => configuredProviders(env).length > 0;

/** Public origin of the site (OAuth callbacks are built from it). */
export function siteUrl(env: Env = process.env): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL.replace(/\/$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

/** Only same-site relative paths ("/movie/1"), so a sign-in link can't bounce you to another site. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
