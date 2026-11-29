"use client";

import Link from "next/link";
import { useState } from "react";
import type { ListPerson } from "@/lib/lists";
import { Avatar } from "../account/account-menu";
import { Dialog } from "../dialog";

/** How many faces the header shows before "+N". */
export const AVATAR_CAP = 4;

const href = (p: ListPerson) => (p.handle ? `/u/${p.handle}` : null);
const keyOf = (p: ListPerson, i: number) => `${p.handle ?? p.name}-${i}`;

/** Overlapping avatars of the first `cap` people, then a "+N" chip for the rest. Pure presentation. */
export function AvatarStack({ people, cap = AVATAR_CAP }: { people: ListPerson[]; cap?: number }) {
  const shown = people.slice(0, cap);
  const more = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-1.5">
      {shown.map((p, i) => (
        <Avatar key={keyOf(p, i)} name={p.name} image={p.image} className="size-7 border-2 border-bg text-[10px]" />
      ))}
      {more > 0 && (
        <span data-more className="num relative z-[1] grid h-7 min-w-7 place-items-center rounded-full border-2 border-bg bg-s3 px-1.5 text-[11px] font-medium text-fg-2">
          +{more}
        </span>
      )}
    </span>
  );
}

/** One person of the list: avatar, name, @handle, linking to their profile. Names render as React text only. */
export function PersonRow({ p, note }: { p: ListPerson; note?: string }) {
  const link = href(p);
  const inner = (
    <>
      <Avatar name={p.name} image={p.image} className="size-11 text-sm" />
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[15px] font-semibold">{p.name}</b>
        <span className="block truncate text-[13px] text-fg-3">{p.handle ? `@${p.handle}` : "No handle yet"}</span>
      </span>
      {note && <span className="shrink-0 text-[13px] text-fg-3">{note}</span>}
    </>
  );
  const cls = "flex min-h-14 items-center gap-3.5 py-2";
  return link ? (
    <Link href={link} className={`${cls} transition-colors hover:bg-white/[0.03]`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/**
 * Who is on a list, under its title: the owner's and the collaborators' avatars (4 at most, then "+N") and "by Name + 2 collaborators".
 * With collaborators the whole cluster is one button that opens everybody (avatar, name, @handle, a link to each profile); alone, the
 * owner is just "by Name". `collaborators` is already what the viewer may see (blocked people left out on the server).
 */
export function ListPeople({ owner, collaborators }: { owner: ListPerson; collaborators: ListPerson[] }) {
  const [open, setOpen] = useState(false);
  const all = [owner, ...collaborators];
  const ownerLink = href(owner);
  const n = collaborators.length;
  if (n === 0) {
    return (
      <span className="inline-flex items-center gap-2.5">
        <AvatarStack people={all} />
        <span>
          by{" "}
          {ownerLink ? (
            <Link href={ownerLink} className="font-medium text-fg hover:underline">
              {owner.name}
            </Link>
          ) : (
            <span className="font-medium text-fg">{owner.name}</span>
          )}
        </span>
      </span>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`by ${owner.name} + ${n} ${n === 1 ? "collaborator" : "collaborators"}. People on this list: ${all.length}`} className="hit press -my-2 inline-flex min-h-11 items-center gap-2.5 text-left">
        <AvatarStack people={all} />
        <span>
          by <span className="font-medium text-fg">{owner.name}</span>
          <span className="text-fg-3">
            {" "}
            + {n} {n === 1 ? "collaborator" : "collaborators"}
          </span>
        </span>
      </button>
      {open && (
        <Dialog label="People on this list" title={`People · ${all.length}`} onClose={() => setOpen(false)}>
          <ul className="divide-y divide-line border-y border-line">
            <li>
              <PersonRow p={owner} note="Owner" />
            </li>
            {collaborators.map((c, i) => (
              <li key={keyOf(c, i)}>
                <PersonRow p={c} note="Collaborator" />
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
