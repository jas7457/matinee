import Link from "next/link";
import type { ReactNode } from "react";
import { ratingsHref } from "@/lib/library";
import { ScrollFade } from "../scroll-fade";

/** The anchors of the Library page (also the targets of the jump links and of the old `/lists` URL). */
export const LIBRARY_SECTIONS = [
  { id: "shelves", label: "Shelves" },
  { id: "lists", label: "Lists" },
  { id: "smart-lists", label: "Smart lists" },
  { id: "reviews", label: "Reviews" },
] as const;

export const sectionClass = (first = false) => `scroll-mt-4 ${first ? "" : "mt-10 border-t border-line pt-8 min-[701px]:mt-12"}`;

/** A Library section: hairline above (except the first), a title, an optional count, and "See all" / actions on the right. */
export function Section({ id, title, count, action, first = false, children }: { id: string; title: string; count?: number; action?: ReactNode; first?: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={sectionClass(first)}>
      <div className="mb-4 flex items-end gap-3.5">
        <h2 id={`${id}-title`} className="text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
          {title}
          {count !== undefined && count > 0 && <span className="num ml-2.5 text-[15px] font-medium text-fg-3">{count}</span>}
        </h2>
        {action && <div className="ml-auto flex items-center gap-3">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** "See all 14" text link. */
export function SeeAll({ href, n }: { href: string; n: number }) {
  return (
    <Link href={href} scroll={false} className="hit press whitespace-nowrap text-sm font-medium text-fg-2 transition-colors hover:text-fg">
      See all <span className="num">{n}</span>
    </Link>
  );
}

const JUMP = "hit press flex h-9 max-[700px]:h-10 shrink-0 items-center whitespace-nowrap rounded-full bg-white/[0.07] px-3.5 text-sm font-medium text-fg transition-colors hover:bg-white/[0.11]";

/** Jump links to the page's sections (a phone has no room for a second tab bar, and the page is one scroll). */
export function JumpNav() {
  return (
    <nav aria-label="On this page" className="pill-row fade-x no-scrollbar -mx-[var(--gutter,0px)] mb-8 flex gap-2 overflow-x-auto">
      <ScrollFade />
      {LIBRARY_SECTIONS.map((s) => (
        <span key={s.id} className="contents">
          <a href={`#${s.id}`} className={JUMP}>
            {s.label}
          </a>
          {/* Ratings: the shelves with the Rating filter on (every title I rated, by date rated), not a section of its own. A real navigation
              (no scroll={false}, which would also stop the scroll to #shelves); the pills inside the browser keep their place instead. */}
          {s.id === "shelves" && (
            <Link href={ratingsHref()} className={JUMP}>
              Ratings
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

export function SectionSkeleton({ h = "h-40" }: { h?: string }) {
  return <div className={`skeleton mt-10 ${h} rounded-2xl`} />;
}
