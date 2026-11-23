import type { Person } from "@/lib/friends";
import { Section } from "../account/settings-section";
import { ExpandList } from "../account/show-more";
import { PersonLink } from "./person-row";
import { UnblockButton } from "./person-actions";

/** Settings → Blocked users: who you blocked, with Unblock. (Unblocking doesn't bring back a friendship.) */
export function BlockedUsers({ people }: { people: Person[] }) {
  return (
    <Section title="Blocked users" hint="Blocked people can’t find you, open your profile or see anything of yours, and you can’t see theirs. Block someone from their profile.">
      {people.length === 0 ? (
        <p className="text-sm text-fg-3">You haven’t blocked anyone.</p>
      ) : (
        <ExpandList limit={5} noun="blocked users" className="divide-y divide-line border-y border-line">
          {people.map((p) => (
            <li key={p.handle} className="flex items-center justify-between gap-3 py-3">
              <PersonLink person={p} plain />
              <UnblockButton handle={p.handle} />
            </li>
          ))}
        </ExpandList>
      )}
    </Section>
  );
}
