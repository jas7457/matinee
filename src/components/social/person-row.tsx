import Link from "next/link";
import type { Person } from "@/lib/friends";
import { Avatar } from "../account/account-menu";

/** Avatar + display name + @handle, linking to the profile. Names are rendered as React text only. */
export function PersonLink({ person, className = "", plain = false, note }: { person: Person; className?: string; /** Small text after the @handle (e.g. "Mutual friend"). */ note?: string; /** No link (blocked people have no profile to open). */ plain?: boolean }) {
  const cls = `flex min-w-0 items-center gap-3.5 ${className}`;
  const inner = (
    <>
      <Avatar name={person.name} image={person.image} className="size-11 text-sm" />
      <span className="min-w-0">
        <b className="block truncate text-[15px] font-semibold">{person.name}</b>
        <span className="block truncate text-[13px] text-fg-3">
          @{person.handle}
          {note ? ` · ${note}` : ""}
        </span>
      </span>
    </>
  );
  return plain ? (
    <div className={cls}>{inner}</div>
  ) : (
    <Link href={`/u/${person.handle}`} className={cls}>
      {inner}
    </Link>
  );
}
