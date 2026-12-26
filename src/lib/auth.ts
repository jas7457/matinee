import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { importPKCS8, SignJWT } from "jose";
import { db, schema } from "@/db";
import { appleSecretMode, configuredProviders, siteUrl } from "./auth-config";
import { appLink } from "./app-link-plugin";
import { ensureHandle } from "./profile";
import { SESSION_DAYS, SESSION_RENEW_DAYS } from "./session-refresh";

/**
 * Apple wants a signed JWT instead of a plain client secret, and it may live at most 6 months. We sign a fresh one from the
 * .p8 key (valid 90 days, cached in memory for a day), so there is nothing to renew. See docs/oauth-setup.md.
 */
let appleSecret: { value: string; at: number } | null = null;
async function appleClientSecret(): Promise<string> {
  const e = process.env;
  if (appleSecretMode() === "static") return e.APPLE_CLIENT_SECRET!;
  if (appleSecret && Date.now() - appleSecret.at < 86_400_000) return appleSecret.value;
  const key = await importPKCS8(e.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n"), "ES256");
  const now = Math.floor(Date.now() / 1000);
  const value = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: e.APPLE_KEY_ID! })
    .setIssuer(e.APPLE_TEAM_ID!)
    .setSubject(e.APPLE_CLIENT_ID!)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt(now)
    .setExpirationTime(now + 90 * 86_400)
    .sign(key);
  appleSecret = { value, at: Date.now() };
  return value;
}

function create() {
  const providers = configuredProviders();
  const e = process.env;
  return betterAuth({
    baseURL: siteUrl(),
    secret: e.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification, rateLimit: schema.rateLimit },
    }),
    socialProviders: {
      ...(providers.includes("google") && { google: { clientId: e.GOOGLE_CLIENT_ID!, clientSecret: e.GOOGLE_CLIENT_SECRET! } }),
      ...(providers.includes("apple") && {
        apple: async () => ({
          clientId: e.APPLE_CLIENT_ID!,
          clientSecret: await appleClientSecret(),
          // Apple sends the name only the first time, and not at all when the user hides it.
          mapProfileToUser: (p: { name?: string }) => ({ name: p.name?.trim() || "Movie fan" }),
        }),
      }),
    },
    // A sign-in lasts a year and is renewed (row + cookie) once a day while used: see src/lib/session-refresh.ts.
    session: { expiresIn: SESSION_DAYS * 86_400, updateAge: SESSION_RENEW_DAYS * 86_400 },
    // Same email from Google and Apple = the same person: link instead of making two accounts.
    account: { accountLinking: { enabled: true, trustedProviders: ["google", "apple"] } },
    // Apple posts the sign-in result back from appleid.apple.com.
    trustedOrigins: ["https://appleid.apple.com"],
    // Every new account gets a unique @handle (friends, later). Never blocks sign-in: Settings assigns one if this fails.
    databaseHooks: {
      user: {
        create: {
          after: async (u) => {
            try {
              await ensureHandle(db, u.id, u.name);
            } catch (err) {
              console.error("handle assignment failed:", err instanceof Error ? err.message : err);
            }
          },
        },
      },
    },
    // Vercel sets (and overwrites any client-sent) x-vercel-forwarded-for; the rate limiter keys on this IP.
    advanced: { ipAddress: { ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"] } },
    // Auth endpoints: 20 requests a minute per IP in general, 10 for starting a sign-in. Kept in Postgres, so it holds across
    // serverless instances. (Better Auth only enforces it in production unless `enabled` is set.)
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 20,
      customRules: {
        "/sign-in/social": { window: 60, max: 10 },
        // "Sign in with Safari instead" (app-link.ts): starting a code is rare; the app polls every ~3 s (20/min) while its screen waits; the headroom is for several phones behind one carrier / home IP.
        "/app-link/start": { window: 60, max: 6 },
        "/app-link/claim": { window: 60, max: 90 },
        "/app-link/cancel": { window: 60, max: 10 },
      },
    },
    plugins: [appLink(db), nextCookies()], // nextCookies must be last
  });
}

let instance: ReturnType<typeof create> | null = null;

/** The Better Auth instance, or null when no provider is configured (accounts off). */
export function getAuth() {
  if (configuredProviders().length === 0) return null;
  return (instance ??= create());
}
