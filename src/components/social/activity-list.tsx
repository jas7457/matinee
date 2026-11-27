import Link from "next/link";
import { fmtStars } from "@/lib/limits";
import type { ActivityItem } from "@/lib/social-queries";
import { Avatar } from "../account/account-menu";
import { Poster } from "../poster";

const VERB = { want_to_watch: "wants to watch", watching: "is watching", watched: "watched", stopped: "stopped watching" } as const;

/** "5m", "3h", "2d" ago. */
export function ago(d: Date, now = new Date()): string {
  const s = Math.max(0, (now.getTime() - d.getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/**
 * What friends did lately. Everything user-written (names, titles, reviews) is plain text children: React escapes it, and
 * reviews keep their line breaks through CSS only.
 */
export function ActivityList({ items }: { items: ActivityItem[] }) {
  return (
    <ul className="max-w-[720px] divide-y divide-line border-y border-line">
      {items.map((a) => {
        const stars = a.rating ? ` · ${fmtStars(a.rating)}★` : "";
        const href = a.href;
        return (
          <li key={`${a.who.handle}-${a.scope}-${a.mediaType}-${a.tmdbId}`} className="flex items-start gap-4 py-4">
            <Link href={`/u/${a.who.handle}`} aria-label={a.who.name}>
              <Avatar name={a.who.name} image={a.who.image} className="size-10 text-sm" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-snug">
                <Link href={`/u/${a.who.handle}`} className="font-semibold hover:underline">
                  {a.who.name}
                </Link>{" "}
                <span className="text-fg-2">
                  {a.kind === "review" ? "reviewed" : a.kind === "rating" ? "rated" : a.status ? VERB[a.status] : "updated"}
                </span>{" "}
                <Link href={href} className="font-semibold hover:underline">
                  {a.title}
                </Link>
                {a.label && <span className="ml-1.5 font-medium text-fg-2">{a.label}</span>}
                {a.mediaType === "tv" && <span className="ml-1.5 rounded-md border border-line-2 px-1.5 py-[3px] align-[1px] text-[11px] font-semibold leading-none text-fg-3">TV</span>}
                <span className="num text-fg-2">{stars}</span>
              </p>
              {a.review && <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-fg-2">{a.review}</p>}
              <p className="mt-1 text-[13px] text-fg-3">{ago(a.at)}</p>
            </div>
            <Link href={href} tabIndex={-1} aria-hidden className="relative h-[60px] w-10 shrink-0 overflow-hidden rounded-md bg-s2 ring-1 ring-white/10">
              <Poster title={a.title} posterPath={a.posterPath} size="w185" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
