import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { importPKCS8, SignJWT } from "jose";
import { db, schema } from "@/db";
import { appleSecretMode, configuredProviders, siteUrl } from "./auth-config";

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
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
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
    // Same email from Google and Apple = the same person: link instead of making two accounts.
    account: { accountLinking: { enabled: true, trustedProviders: ["google", "apple"] } },
    // Apple posts the sign-in result back from appleid.apple.com.
    trustedOrigins: ["https://appleid.apple.com"],
    plugins: [nextCookies()], // must be last
  });
}

let instance: ReturnType<typeof create> | null = null;

/** The Better Auth instance, or null when no provider is configured (accounts off). */
export function getAuth() {
  if (configuredProviders().length === 0) return null;
  return (instance ??= create());
}
