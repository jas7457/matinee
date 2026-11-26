import { SiteFooter } from "@/components/site-footer";
import { GRID } from "@/components/movie-card";
import type { BrowseItem } from "../_data";
import { BottomBar } from "./bottom-bar";
import { FilterBar } from "./filter-bar";
import { PosterCard } from "./poster-card";
import { SectionTabs } from "./section-tabs";
import { TabsHeader } from "./tabs-header";
import type { Mode } from "./nav";

/** A browse page in the tabs direction: header (primary: mode) → page title tabs (secondary: section) → filter bar → grid. */
export function BrowsePage({ mode, section, items, pills, sort, noun }: { mode: Mode; section: string; items: BrowseItem[]; pills: string[]; sort: string; noun: string }) {
  return (
    <>
      <div className="flex-1">
        <TabsHeader mode={mode} />
        <main>
          <SectionTabs mode={mode} active={section} />
          <FilterBar pills={pills} sort={sort} count={items.length} noun={noun} />
          <div className="wrap pt-6">
            <div className={GRID}>
              {items.map((it, i) => (
                <PosterCard key={it.id} item={it} priority={i < 6} />
              ))}
            </div>
          </div>
        </main>
      </div>
      <SiteFooter />
      <BottomBar mode={mode} />
    </>
  );
}
