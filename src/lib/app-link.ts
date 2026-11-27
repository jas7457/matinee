import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { appLinkCodes } = schema;

/**
 * "Sign in with Safari instead": a quiet fallback for the installed iPhone app, for when Google's sign-in can't hand its result back to the home-screen
 * app (it runs in an in-app sheet there). A device-authorization style handoff (RFC 8628):
 *
 *  1. the APP starts a link: we make a short code to type into Safari and a long secret that only the app gets (an HttpOnly cookie; we store its hash);
 *  2. in SAFARI, signed in the normal way, the person types the code, sees "Sign in the Matinee app on this iPhone as <name>?" and approves;
 *  3. the app polls with its secret; once approved it swaps the secret for its OWN session cookie, exactly once.
 *
 * Security: codes live 10 minutes, are single use, and only a signed-in person can approve (the user id comes from the session); the session is
 * only ever handed to whoever holds the secret from step 1 (a code alone is worthless); starts are rate limited per IP, approvals per user, polling per
 * row; the approval screen names the device so nobody approves a stranger's request blindly. Nothing here touches the normal OAuth flow.
 */
export const LINK_TTL_MS = 10 * 60_000;
export const LINK_MAX_STARTS_PER_MINUTE = 5;
export const LINK_MAX_STARTS_PER_HOUR = 20;
export const LINK_MIN_POLL_GAP_MS = 1000;

/** No 0/O, 1/I/L, U: easy to read off a phone and type. 30^8 ≈ 6.5 × 10^11 codes. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const CODE_LENGTH = 8;

export class LinkRateError extends Error {
  constructor() {
    super("Too many sign-in attempts. Please wait a bit and try again.");
    this.name = "LinkRateError";
  }
}

export const hashSecret = (secret: string) => createHash("sha256").update(`app-link-secret:${secret}`).digest("hex");
export const hashIp = (ip: string) => createHash("sha256").update(`app-link-ip:${ip}`).digest("hex");

export function generateCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}
/** "ABCD-EFGH" for display. */
export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** What the person typed → the canonical code, or null when it can't be one (wrong length or characters). Case, spaces and dashes are ignored. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== CODE_LENGTH) return null;
  for (const ch of c) if (!CODE_ALPHABET.includes(ch)) return null;
  return c;
}

/** 256 bits, base64url: the secret only the starting app holds. */
export const generateSecret = () => randomBytes(32).toString("base64url");
/** Shape check before hashing (cookies are attacker-controlled input). */
export const isSecretShape = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);

const isUniqueViolation = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string } };
  return x?.code === "23505" || x?.cause?.code === "23505";
};

export type StartedLink = { code: string; secret: string; expiresAt: Date };

/** Step 1 (the app). Rate limited per IP; sweeps rows that expired more than an hour ago. */
export async function startLink(db: Db, input: { ip: string; device: string; now?: Date }): Promise<StartedLink> {
  const now = input.now ?? new Date();
  const ipHash = hashIp(input.ip);
  const [{ minute, hour }] = await db
    .select({
      minute: sql<number>`count(*) filter (where ${appLinkCodes.createdAt} > ${new Date(now.getTime() - 60_000).toISOString()}::timestamptz)::int`,
      hour: sql<number>`count(*)::int`,
    })
    .from(appLinkCodes)
    .where(and(eq(appLinkCodes.ipHash, ipHash), gt(appLinkCodes.createdAt, new Date(now.getTime() - 3_600_000))));
  if (minute >= LINK_MAX_STARTS_PER_MINUTE || hour >= LINK_MAX_STARTS_PER_HOUR) throw new LinkRateError();
  await db.delete(appLinkCodes).where(lt(appLinkCodes.expiresAt, new Date(now.getTime() - 3_600_000)));

  const secret = generateSecret();
  const expiresAt = new Date(now.getTime() + LINK_TTL_MS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    try {
      await db.insert(appLinkCodes).values({ code, secretHash: hashSecret(secret), ipHash, device: input.device.slice(0, 20), createdAt: now, expiresAt });
      return { code, secret, expiresAt };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e; // a code collision: draw another
    }
  }
  throw new Error("could not allocate a link code");
}

/** Step 2a (Safari): what is this code for? Null when it doesn't exist, expired or was already used. Doesn't change anything. */
export async function lookupLink(db: Db, rawCode: unknown, now = new Date()): Promise<{ device: string } | null> {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const [row] = await db
    .select({ device: appLinkCodes.device })
    .from(appLinkCodes)
    .where(and(eq(appLinkCodes.code, code), eq(appLinkCodes.status, "pending"), gt(appLinkCodes.expiresAt, now)));
  return row ?? null;
}

/** Step 2b (Safari, signed in as `userId`): approve the code. One atomic update, so a code can be approved once. False = unknown / expired / used. */
export async function approveLink(db: Db, userId: string, rawCode: unknown, now = new Date()): Promise<boolean> {
  const code = normalizeCode(rawCode);
  if (!code) return false;
  const rows = await db
    .update(appLinkCodes)
    .set({ status: "approved", userId, approvedAt: now })
    .where(and(eq(appLinkCodes.code, code), eq(appLinkCodes.status, "pending"), gt(appLinkCodes.expiresAt, now)))
    .returning({ id: appLinkCodes.id });
  return rows.length === 1;
}

export type ClaimResult = { status: "pending" | "slow" | "expired" | "gone" } | { status: "approved"; userId: string };

/**
 * Step 3 (the app): trade the secret for the approved user, exactly once (the row flips to `consumed` in the same statement that returns the user).
 * `pending` while waiting; `slow` when polled more often than once a second; `expired` / `gone` end the attempt.
 */
export async function claimLink(db: Db, secret: unknown, now = new Date()): Promise<ClaimResult> {
  if (!isSecretShape(secret)) return { status: "gone" };
  const secretHash = hashSecret(secret);
  const [row] = await db
    .select({ id: appLinkCodes.id, status: appLinkCodes.status, expiresAt: appLinkCodes.expiresAt })
    .from(appLinkCodes)
    .where(eq(appLinkCodes.secretHash, secretHash));
  if (!row || row.status === "consumed") return { status: "gone" };
  if (row.expiresAt <= now) {
    await db.delete(appLinkCodes).where(eq(appLinkCodes.id, row.id));
    return { status: "expired" };
  }
  if (row.status === "approved") {
    const done = await db
      .update(appLinkCodes)
      .set({ status: "consumed", consumedAt: now })
      .where(and(eq(appLinkCodes.id, row.id), eq(appLinkCodes.status, "approved"), gt(appLinkCodes.expiresAt, now)))
      .returning({ userId: appLinkCodes.userId });
    return done.length === 1 && done[0].userId ? { status: "approved", userId: done[0].userId } : { status: "gone" };
  }
  const polled = await db
    .update(appLinkCodes)
    .set({ lastPolledAt: now })
    .where(and(eq(appLinkCodes.id, row.id), eq(appLinkCodes.status, "pending"), or(isNull(appLinkCodes.lastPolledAt), lt(appLinkCodes.lastPolledAt, new Date(now.getTime() - LINK_MIN_POLL_GAP_MS)))))
    .returning({ id: appLinkCodes.id });
  return { status: polled.length === 1 ? "pending" : "slow" };
}

/** The app gave up (Cancel): drop the row so the code stops working. */
export async function cancelLink(db: Db, secret: unknown): Promise<void> {
  if (!isSecretShape(secret)) return;
  await db.delete(appLinkCodes).where(eq(appLinkCodes.secretHash, hashSecret(secret)));
}
