import Link from "next/link";
import type { ListVisibility } from "@/lib/list-access";
import type { ListCard, ListPerson } from "@/lib/lists";
import { Avatar } from "../account/account-menu";
import { Film, Globe, LinkIcon, Lock, Users } from "../icons";
import { Poster } from "../poster";

const IMG = "https://image.tmdb.org/t/p";

/**
 * A list's cover. `banner` (list page): the first four posters side by side, or the chosen movie's backdrop. `tile` (lists, profile): a 2×2
 * square. Pure presentation: the poster paths come from the server.
 */
export function ListCover({ posters, backdrop, name, variant = "tile", className = "" }: { posters: (string | null)[]; backdrop?: string | null; name: string; variant?: "banner" | "tile"; className?: string }) {
  const box = variant === "banner" ? "h-[128px] min-[701px]:h-[196px]" : "aspect-square";
  if (backdrop) {
    return (
      <div className={`relative overflow-hidden bg-s2 ${box} ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${IMG}/${variant === "banner" ? "w1280" : "w780"}${backdrop}`} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        {variant === "banner" && <i className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-bg/80 to-transparent" />}
      </div>
    );
  }
  const shown = posters.slice(0, 4);
  if (shown.length === 0) {
    return (
      <div className={`grid place-items-center bg-s2 ${box} ${className}`}>
        <Film className="size-8 text-fg-3" strokeWidth={1.25} />
      </div>
    );
  }
  // Banner: the posters side by side. Tile: 1 = one poster, 2 = two columns, 3 = one tall + two stacked, 4 = 2×2.
  const n = shown.length;
  const cell = (p: string | null, i: number, extra = "") => (
    <div key={i} className={`relative min-h-0 overflow-hidden bg-s2 ${extra}`}>
      {p ? <Poster title={name} posterPath={p} size="w342" /> : null}
    </div>
  );
  return (
    <div className={`relative overflow-hidden bg-s2 ${box} ${className}`}>
      {variant === "banner" ? (
        <div className="grid size-full gap-px" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {shown.map((p, i) => cell(p, i))}
        </div>
      ) : (
        <div className={`grid size-full gap-px ${n === 1 ? "" : n === 2 ? "grid-cols-2" : "grid-cols-2 grid-rows-2"}`}>
          {shown.map((p, i) => cell(p, i, n === 3 && i === 0 ? "row-span-2" : ""))}
        </div>
      )}
      {variant === "banner" && <i className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-bg/80 to-transparent" />}
    </div>
  );
}

export const VISIBILITY_LABEL: Record<ListVisibility, string> = { private: "Private", link: "Private with link", friends: "Friends", public: "Public" };
export const VISIBILITY_HINT: Record<ListVisibility, string> = {
  private: "Only you (and collaborators) can see it.",
  link: "Not listed anywhere. Anyone with the link can view it, signed in or not.",
  friends: "Your friends can see it, and it shows on your profile for them.",
  public: "Anyone can see it, and it shows on your profile.",
};

export function VisibilityIcon({ v, className = "size-3.5" }: { v: ListVisibility; className?: string }) {
  const Icon = v === "private" ? Lock : v === "link" ? LinkIcon : v === "friends" ? Users : Globe;
  return <Icon className={className} />;
}

/** "Private with link" etc., as a quiet inline label. */
export function VisibilityBadge({ v, collaborative = false }: { v: ListVisibility; collaborative?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-fg-3">
      <VisibilityIcon v={v} />
      {VISIBILITY_LABEL[v]}
      {collaborative ? " · Collaborative" : ""}
    </span>
  );
}

const personHref = (p: ListPerson) => (p.handle ? `/u/${p.handle}` : null);

/** Owner and collaborators: overlapping avatars, then "by Name" (+ "and 2 others"). Plain text only. */
export function People({ owner, collaborators }: { owner: ListPerson; collaborators: ListPerson[] }) {
  const all = [owner, ...collaborators];
  const link = personHref(owner);
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="flex -space-x-1.5">
        {all.slice(0, 4).map((p, i) => (
          <Avatar key={`${p.handle ?? p.name}-${i}`} name={p.name} image={p.image} className="size-6 border-2 border-bg text-[10px]" />
        ))}
      </span>
      <span>
        by{" "}
        {link ? (
          <Link href={link} className="font-medium text-fg hover:underline">
            {owner.name}
          </Link>
        ) : (
          <span className="font-medium text-fg">{owner.name}</span>
        )}
        {collaborators.length > 0 && (
          <span className="text-fg-3">
            {" "}
            + {collaborators.length} {collaborators.length === 1 ? "collaborator" : "collaborators"}
          </span>
        )}
      </span>
    </span>
  );
}

/** One list in a listing (my lists, a profile's Lists tab): cover tile, name, counts and visibility. */
export function ListRow({ l, showOwner = false }: { l: ListCard; showOwner?: boolean }) {
  return (
    <li>
      <Link href={`/l/${l.slug}`} className="group flex items-center gap-4 py-4 transition-colors hover:bg-white/[0.03] min-[701px]:gap-5">
        <ListCover posters={l.posters} backdrop={l.coverBackdrop} name={l.name} className="w-[76px] shrink-0 rounded-xl ring-1 ring-white/10 min-[701px]:w-[92px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold leading-tight tracking-[-0.01em] group-hover:underline">{l.name}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-fg-3">
            <span>
              <b className="num font-medium text-fg-2">{l.itemCount}</b> {l.itemCount === 1 ? "movie" : "movies"}
            </span>
            <VisibilityBadge v={l.visibility} collaborative={l.collaborative} />
            {showOwner && <span>by {l.owner.name}</span>}
          </span>
          {l.description && <span className="mt-1.5 line-clamp-1 block text-[14px] text-fg-2">{l.description}</span>}
        </span>
      </Link>
    </li>
  );
}

