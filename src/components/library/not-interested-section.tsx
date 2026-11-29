import Link from "next/link";
import { db } from "@/db";
import { ChevronRight, EyeOff } from "@/components/icons";
import { countNotInterested } from "@/lib/not-interested";
import { sectionClass } from "./section";

/** Last Library section: the way into the "Not interested" page (titles kept out of discovery), with how many there are. */
export async function NotInterestedSection({ userId }: { userId: string }) {
  const n = await countNotInterested(db, userId).catch(() => 0);
  return (
    <section id="not-interested" aria-labelledby="not-interested-title" className={sectionClass()}>
      <Link href="/library/not-interested" className="hit press group/ni flex max-w-[760px] items-center gap-3.5 rounded-xl py-1 text-fg">
        <EyeOff className="size-5 text-fg-3" />
        <span className="min-w-0 flex-1">
          <span id="not-interested-title" className="block text-[17px] font-semibold leading-tight">
            Not interested
            {n > 0 && <span className="num ml-2.5 text-[15px] font-medium text-fg-3">{n}</span>}
          </span>
          <span className="mt-0.5 block text-[14px] leading-snug text-fg-3">{n > 0 ? "Titles kept out of your discovery lists. Bring any back." : "Titles you hide from discovery show up here."}</span>
        </span>
        <ChevronRight className="size-4 text-fg-3 transition-transform group-hover/ni:translate-x-0.5" />
      </Link>
    </section>
  );
}
