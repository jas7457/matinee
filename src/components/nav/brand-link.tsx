"use client";

import Link from "next/link";
import { TV_ENABLED } from "@/lib/features";
import { homeHref } from "@/lib/nav";
import { Wordmark } from "../wordmark";
import { useRememberedSide } from "./use-nav";

/** The wordmark: home of the side you are on (`/` for Movies, `/tv` for TV; the side comes from the `matinee_side` cookie). */
export function BrandLink() {
  const side = useRememberedSide();
  return (
    <Link href={homeHref(side, TV_ENABLED)} aria-label="Matinee home" className="pt-0.5">
      <Wordmark className="text-[32px] min-[701px]:text-4xl" />
    </Link>
  );
}
