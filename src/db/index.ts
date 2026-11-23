import "server-only";
import { createDb, type Db } from "./client";

const globalForDb = globalThis as unknown as { __db?: Db };

/** Shared database connection for the Next.js app. */
export const db: Db = globalForDb.__db ?? (globalForDb.__db = createDb());

export * as schema from "./schema";
