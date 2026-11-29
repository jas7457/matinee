import { db } from "@/db";
import { ListPlus } from "@/components/icons";
import { ListRow } from "@/components/lists/list-ui";
import { NewListSection } from "@/components/lists/new-list-button";
import { LISTS_CAP } from "@/lib/library";
import { myLists } from "@/lib/lists";
import { SeeAll, sectionClass } from "./section";

/** Section 4: my lists, the ones shared with me, and "New list" (the `/lists` page, moved in). */
export async function ListsSection({ userId, all, openNew }: { userId: string; all: boolean; openNew: boolean }) {
  const every = await myLists(db, userId);
  const mine = every.filter((l) => l.role === "owner");
  const shared = every.filter((l) => l.role !== "owner");
  const cap = <T,>(xs: T[]) => (all ? xs : xs.slice(0, LISTS_CAP));
  const seeAll = (n: number) => (!all && n > LISTS_CAP ? <SeeAll href="/library?lists=all#lists" n={n} /> : null);
  return (
    <section id="lists" aria-labelledby="lists-title" className={sectionClass()}>
      <NewListSection autoOpen={openNew}>
        {every.length === 0 ? (
          <div className="mx-auto max-w-[460px] px-5 pb-6 pt-6 text-center text-fg-2">
            <ListPlus className="mx-auto mb-[18px] size-12 text-fg-3" strokeWidth={1.25} />
            <h3 className="mb-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-fg">Make your first list</h3>
            <p className="leading-normal">A movie night queue, your all-time ranking, picks for a friend. Lists show where each title streams for you, with real scores.</p>
          </div>
        ) : (
          <div className="max-w-[760px] space-y-8">
            {mine.length > 0 && (
              <div>
                {/* The sub-heading only earns its place next to "Shared with you". */}
                <div className="mb-1 flex items-center">
                  {shared.length > 0 && <h3 className="text-[15px] font-semibold text-[var(--heading)]">Your lists</h3>}
                  <span className="ml-auto">{seeAll(mine.length)}</span>
                </div>
                <ul className="divide-y divide-line border-y border-line">
                  {cap(mine).map((l) => (
                    <ListRow key={l.slug} l={l} manage />
                  ))}
                </ul>
              </div>
            )}
            {shared.length > 0 && (
              <div>
                <div className="mb-1 flex items-center">
                  <h3 className="text-[15px] font-semibold text-[var(--heading)]">Shared with you</h3>
                  <span className="ml-auto">{seeAll(shared.length)}</span>
                </div>
                <ul className="divide-y divide-line border-y border-line">
                  {cap(shared).map((l) => (
                    <ListRow key={l.slug} l={l} showOwner manage />
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </NewListSection>
    </section>
  );
}
