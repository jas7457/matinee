import type { Metadata } from "next";
import { smartListMetadata } from "./page-title";
import type { ViewForViewer } from "./shared-views";
import { summarizeView } from "./smart-list";
import { namesFor, type loadSummaryNames } from "./smart-list-data";
import { resolveViewParams } from "./view-params";

/** The smart list as the visitor's OWN lookup found it (`getViewForViewer`: null = they may not open it), and the names the summary needs (loaded only when a preview is shown). */
type Names = Awaited<ReturnType<typeof loadSummaryNames>>;

/** The link preview (og / twitter) shows the list only when anyone could open it (link / public); everything else, and anyone who can't open it, gets the generic card. */
export function smartListPreviewOf(found: ViewForViewer | null): ViewForViewer | null {
  return found && (found.view.visibility === "link" || found.view.visibility === "public") ? found : null;
}

/** The page's metadata, derived only from what THIS visitor may open (so a blocked viewer never gets the name, filters or owner in the tags). */
export async function smartListMetadataFor(found: ViewForViewer | null, loadNames: () => Promise<Names>): Promise<Metadata> {
  const preview = smartListPreviewOf(found);
  const names = preview ? await loadNames() : null;
  return smartListMetadata(found?.view.name ?? null, preview && names ? { name: preview.view.name, ownerName: preview.owner.name, summary: summarizeView(resolveViewParams(preview.view.params, preview.ownerServices), preview.view.scope, namesFor(names, preview.view.scope)) } : null);
}
