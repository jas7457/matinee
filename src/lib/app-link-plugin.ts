import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, formCsrfMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "../db/schema";
import { cancelLink, claimLink, formatCode, LINK_TTL_MS, LinkRateError, startLink } from "./app-link";
import { deviceNoun } from "./push-client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** The secret cookie only reaches these endpoints, never a page or any other route. */
const COOKIE_PATH = "/api/auth/app-link";

/** Vercel overwrites x-vercel-forwarded-for (a client can't forge it); the same header order as the rest of Better Auth here. */
function requestIp(headers: Headers | undefined): string {
  const raw = headers?.get("x-vercel-forwarded-for") ?? headers?.get("x-forwarded-for") ?? headers?.get("x-real-ip") ?? "unknown";
  return raw.split(",")[0]!.trim().slice(0, 64) || "unknown";
}

/**
 * Better Auth plugin behind "Sign in with Safari instead" (logic and rules in app-link.ts):
 *   POST /api/auth/app-link/start   (the app)  → { code, expiresIn }; sets the HttpOnly secret cookie (SameSite=Strict, this path only)
 *   POST /api/auth/app-link/claim   (the app)  → { status }; when the code was approved in Safari: creates the app's OWN session and cookie, once
 *   POST /api/auth/app-link/cancel  (the app)  → drops the link
 * Approval is a server action on /link (src/app/link-actions.ts). `formCsrfMiddleware` (Origin / Fetch-Metadata check, as on Better Auth's own sign-in POSTs) guards them, and the secret cookie is SameSite=Strict,
 * and the limiter in auth.ts gives each its own per-IP rule.
 */
export const appLink = (db: Db) =>
  ({
    id: "app-link",
    endpoints: {
      appLinkStart: createAuthEndpoint("/app-link/start", { method: "POST", use: [formCsrfMiddleware] }, async (ctx) => {
        ctx.setHeader("Cache-Control", "no-store");
        try {
          const ua = ctx.request?.headers.get("user-agent") ?? "";
          const started = await startLink(db, { ip: requestIp(ctx.request?.headers), device: deviceNoun(ua) });
          const cookie = ctx.context.createAuthCookie("app_link", { maxAge: Math.floor(LINK_TTL_MS / 1000) });
          ctx.setCookie(cookie.name, started.secret, { ...cookie.attributes, path: COOKIE_PATH, sameSite: "strict", httpOnly: true });
          return ctx.json({ code: formatCode(started.code), expiresIn: Math.floor(LINK_TTL_MS / 1000) });
        } catch (e) {
          if (e instanceof LinkRateError) throw new APIError("TOO_MANY_REQUESTS", { message: e.message });
          console.error("app-link start failed:", e instanceof Error ? e.message : e);
          throw new APIError("INTERNAL_SERVER_ERROR", { message: "Couldn’t start. Please try again." });
        }
      }),

      appLinkClaim: createAuthEndpoint("/app-link/claim", { method: "POST", use: [formCsrfMiddleware] }, async (ctx) => {
        ctx.setHeader("Cache-Control", "no-store");
        const cookie = ctx.context.createAuthCookie("app_link");
        const secret = ctx.getCookie(cookie.name);
        let result;
        try {
          result = await claimLink(db, secret);
        } catch (e) {
          console.error("app-link claim failed:", e instanceof Error ? e.message : e);
          throw new APIError("INTERNAL_SERVER_ERROR", { message: "Couldn’t check. Please try again." });
        }
        if (result.status === "approved") {
          const user = await ctx.context.internalAdapter.findUserById(result.userId);
          if (!user) return ctx.json({ status: "gone" });
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          ctx.setCookie(cookie.name, "", { ...cookie.attributes, path: COOKIE_PATH, sameSite: "strict", httpOnly: true, maxAge: 0 });
          return ctx.json({ status: "approved" });
        }
        if (result.status === "expired" || result.status === "gone") ctx.setCookie(cookie.name, "", { ...cookie.attributes, path: COOKIE_PATH, sameSite: "strict", httpOnly: true, maxAge: 0 });
        return ctx.json({ status: result.status });
      }),

      appLinkCancel: createAuthEndpoint("/app-link/cancel", { method: "POST", use: [formCsrfMiddleware] }, async (ctx) => {
        ctx.setHeader("Cache-Control", "no-store");
        const cookie = ctx.context.createAuthCookie("app_link");
        await cancelLink(db, ctx.getCookie(cookie.name)).catch(() => {});
        ctx.setCookie(cookie.name, "", { ...cookie.attributes, path: COOKIE_PATH, sameSite: "strict", httpOnly: true, maxAge: 0 });
        return ctx.json({ ok: true });
      }),
    },
  }) satisfies BetterAuthPlugin;
