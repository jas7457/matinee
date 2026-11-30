import { ActivityBrowser, loadShelves } from "@/components/activity/activity-browser";
import { LIBRARY_BASE } from "@/lib/library";
import type { ActivityParams } from "@/lib/activity-view";
import type { Prefs } from "@/lib/prefs";
import type { CountryCode } from "@/lib/countries";
import { Section } from "./section";

/**
 * Section 3: my shelves (Want to watch / Watching / Watched / Stopped), with a Rating filter instead of a separate ratings grid. The very same
 * browser a friend's profile uses (components/activity); only mine has the "now streaming" chips, TV progress bars and no "Seen by me".
 */
export async function Shelves({ userId, prefs, params, country, hideRatings = false }: { userId: string; prefs: Prefs; params: ActivityParams; country: CountryCode; hideRatings?: boolean }) {
  const rows = await loadShelves({ viewerId: userId, ownerId: userId, prefs, params, country, hideRatings });
  return (
    <Section id="shelves" title="Shelves">
      <ActivityBrowser rows={rows} ownerId={userId} ownerName="You" viewerId={userId} prefs={prefs} params={params} base={LIBRARY_BASE} country={country} hideRatings={hideRatings} />
    </Section>
  );
}
