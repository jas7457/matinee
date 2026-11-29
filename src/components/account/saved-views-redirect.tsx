"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Settings → Saved views moved to Library → Smart lists: an old `/settings#saved-views` link (a hash never reaches the server) goes there. */
export function SavedViewsRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (window.location.hash === "#saved-views") router.replace("/library#smart-lists");
  }, [router]);
  return null;
}
