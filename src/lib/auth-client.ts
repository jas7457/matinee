"use client";

import { createAuthClient } from "better-auth/react";

/** Browser side of Better Auth (same origin, /api/auth). Only used for the sign-in / sign-out calls. */
export const authClient = createAuthClient();
