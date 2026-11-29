"use client";

import { createContext, useContext } from "react";

/** On a smart list's page: the US day the owner last looked ("YYYY-MM-DD"), kept for the whole visit so the "New" chips don't vanish when the visit is recorded. Null elsewhere. */
export const NewSinceContext = createContext<string | null>(null);
export const useNewSince = () => useContext(NewSinceContext);
