import Link from "next/link";
import { ScrollToCurrent } from "../scroll-to-current";
import { ScrollFade } from "../scroll-fade";
import { REVIEW_FILTERS, type ReviewKind } from "@/lib/review-rows";

/** The All · Movies · TV · Seasons · Episodes pills of a review list (plain links: the page re-renders on the server for the new kind). */
export function KindFilter({ current, counts, href }: { current: ReviewKind; counts: Record<ReviewKind, number>; /** The URL of a kind (the page decides where the filter lives). */ href: (k: ReviewKind) => string }) {
  return (
    <nav aria-label="Kind of review" className="pill-row fade-x no-scrollbar mb-3 flex gap-2 overflow-x-auto">
      <ScrollToCurrent />
      <ScrollFade />
      {REVIEW_FILTERS.map((f) => (
        <Link
          key={f.kind}
          href={href(f.kind)}
          scroll={false}
          aria-current={f.kind === current ? "page" : undefined}
          className={`hit press flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium max-[700px]:h-10 max-[700px]:text-sm transition-colors ${f.kind === current ? "bg-fg text-bg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
        >
          {f.label}
          <span className={`num ${f.kind === current ? "text-bg/70" : "text-fg-3"}`}>{counts[f.kind]}</span>
        </Link>
      ))}
    </nav>
  );
}
