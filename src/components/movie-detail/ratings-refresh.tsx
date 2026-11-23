"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Scores for a movie we'd never seen are being fetched in the background: look again a few seconds after the first paint, and
 * once more later. The page stops rendering this as soon as the scores are there (or the background lookup gave up).
 */
export function RatingsRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timers = [3500, 10000].map((ms) => setTimeout(() => router.refresh(), ms));
    return () => timers.forEach(clearTimeout);
  }, [router]);
  return null;
}
