import type { Person } from "@/lib/friends";
import { Section } from "../account/settings-section";
import { ExpandList } from "../account/show-more";
import { PersonLink } from "./person-row";
import { UnmuteButton } from "./person-actions";

/** Settings → Muted friends: friends whose activity and reviews you hid (still friends; they never learn), with Unmute. */
export function MutedFriends({ people }: { people: Person[] }) {
  return (
    <Section title="Muted friends" hint="Muted friends stay your friends, but their activity and reviews stay out of your feed and your bell. They aren’t told. Mute someone from their profile or the Friends list.">
      {people.length === 0 ? (
        <p className="text-sm text-fg-3">You haven’t muted anyone.</p>
      ) : (
        <ExpandList limit={5} noun="muted friends" className="divide-y divide-line border-y border-line">
          {people.map((p) => (
            <li key={p.handle} className="flex items-center justify-between gap-3 py-3">
              <PersonLink person={p} />
              <UnmuteButton handle={p.handle} />
            </li>
          ))}
        </ExpandList>
      )}
    </Section>
  );
}
