import type { Person } from "@/lib/friends";
import { PersonLink } from "./person-row";
import { UnblockButton } from "./person-actions";

/** Settings → Blocked users: who you blocked, with Unblock. (Unblocking doesn't bring back a friendship.) */
export function BlockedUsers({ people }: { people: Person[] }) {
  return (
    <section className="border-t border-line py-7">
      <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">Blocked users</h2>
      <p className="mb-4 mt-1.5 max-w-[60ch] text-[14px] leading-snug text-fg-3">Blocked people can’t find you, open your profile or see anything of yours, and you can’t see theirs. Block someone from their profile.</p>
      {people.length === 0 ? (
        <p className="text-sm text-fg-3">You haven’t blocked anyone.</p>
      ) : (
        <ul className="max-w-[560px] divide-y divide-line border-y border-line">
          {people.map((p) => (
            <li key={p.handle} className="flex items-center justify-between gap-3 py-3">
              <PersonLink person={p} plain />
              <UnblockButton handle={p.handle} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
