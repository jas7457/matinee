import { ActivityBrowser } from "@/components/activity/activity-browser";
import { selfOwner } from "@/lib/activity";
import { LIBRARY_BASE } from "@/lib/library";
import type { ActivityParams } from "@/lib/activity-view";
import type { Prefs } from "@/lib/prefs";
import { Section } from "./section";

/**
 * Section 3: my shelves (Want to watch / Watching / Watched / Stopped), with a Rating filter instead of a separate ratings grid. The very same
 * browser a friend's profile uses (components/activity); only mine has the "now streaming" chips, TV progress bars and no "Seen by me".
 */
export function Shelves({ userId, prefs, params }: { userId: string; prefs: Prefs; params: ActivityParams }) {
  return (
    <Section id="shelves" title="Shelves">
      <ActivityBrowser owner={selfOwner(userId)} ownerName="You" viewerId={userId} prefs={prefs} params={params} base={LIBRARY_BASE} />
    </Section>
  );
}
