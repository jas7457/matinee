import Link from "next/link";
import type { ListWithMovie } from "@/lib/lists";
import { VisibilityIcon } from "./list-ui";

/** "Lists with this movie" on the movie page: compact, only lists the viewer may see. Plain text from the server. */
export function ListsWithMovie({ lists }: { lists: ListWithMovie[] }) {
  if (lists.length === 0) return null;
  return (
    <section aria-label="Lists with this movie">
      <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
        On lists
        <small className="text-sm font-normal tracking-normal text-fg-3">{lists.length}</small>
      </h2>
      <ul className="max-w-[640px] divide-y divide-line border-y border-line">
        {lists.map((l) => (
          <li key={l.slug}>
            <Link href={`/l/${l.slug}`} className="group flex items-center gap-3 py-3 transition-colors hover:bg-white/[0.03]">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium group-hover:underline">{l.name}</span>
                <span className="block truncate text-[13px] text-fg-3">
                  {l.itemCount} {l.itemCount === 1 ? "movie" : "movies"} · {l.role === "owner" ? "Yours" : l.role === "collaborator" ? `Shared with you by ${l.owner.name}` : `by ${l.owner.name}`}
                </span>
              </span>
              {l.role !== "viewer" && <VisibilityIcon v={l.visibility} className="size-3.5 shrink-0" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
