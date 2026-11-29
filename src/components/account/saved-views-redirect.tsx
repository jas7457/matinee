"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Settings → Saved views moved to Library → Smart lists: an old `/settings#saved-views` link (a hash never reaches the server) goes there. */
export const savedViewsRedirectTarget = (hash: string): string | null => (hash === "#saved-views" ? "/library#smart-lists" : null);

export function SavedViewsRedirect() {
  const router = useRouter();
  useEffect(() => {
    const to = savedViewsRedirectTarget(window.location.hash);
    if (to) router.replace(to);
  }, [router]);
  return null;
}
