"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { switchWhen, type WhenScope } from "@/lib/when";
import { WHEN_OPTIONS, type When } from "@/lib/movie-filters";
import { Segmented } from "./filters/popover-parts";

/**
 * "Now / Coming soon" next to a page's title. Navigates to the same page with `?when=soon` (or without it), keeping the other
 * filters that make sense in the target view (see `switchWhen`). Reads the live query string when clicked, so it never goes stale.
 */
export function WhenSwitch({ scope, when }: { scope: WhenScope; when: When }) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(when);

  function go(to: When) {
    if (to === shown) return;
    const current = Object.fromEntries(new URLSearchParams(window.location.search));
    const qs = new URLSearchParams(switchWhen(current, to, scope)).toString();
    startTransition(() => {
      setShown(to);
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  return <Segmented inline label="View" options={WHEN_OPTIONS.map((o) => ({ value: o.key, label: o.label }))} value={shown} onChange={go} />;
}
