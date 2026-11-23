"use client";

import { useLayoutEffect } from "react";
import { PALETTE_COOKIE, PALETTES } from "@/lib/palettes";

/** Dev only in practice: Strict Mode's remount clears the attribute the inline script set, so re-apply it. */
export function PaletteSync() {
  useLayoutEffect(() => {
    const m = document.cookie.match(new RegExp(`(?:^|; )${PALETTE_COOKIE}=([^;]*)`));
    const name = PALETTES.find((p) => p.name === m?.[1])?.name;
    if (name && document.documentElement.getAttribute("data-palette") !== name) document.documentElement.setAttribute("data-palette", name);
  }, []);
  return null;
}
