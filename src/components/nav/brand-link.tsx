import Link from "next/link";
import { Wordmark } from "../wordmark";

/** The wordmark: always the home page (Movies). */
export function BrandLink() {
  return (
    <Link href="/" aria-label="Matinee home" className="hit press pt-0.5">
      <Wordmark className="text-[32px] min-[701px]:text-4xl" />
    </Link>
  );
}
