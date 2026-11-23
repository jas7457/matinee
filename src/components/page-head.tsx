import { Suspense } from "react";
import type { RawParams, Scope, When } from "@/lib/movie-filters";
import { WhenSwitch } from "./when-switch";

const COPY: Record<Scope, { title: string; now: string; soon: string }> = {
  theaters: {
    title: "In theaters",
    now: "What’s playing in US theaters now, with real scores. No showtimes.",
    soon: "Opening in US theaters in the coming months, soonest first. Trailers and early scores.",
  },
  home: {
    title: "At home",
    now: "New movies you can watch tonight, with real scores.",
    soon: "Announced US home dates only: streaming premieres and digital releases, with early scores.",
  },
};

/** The page title with the Now / Coming soon switch next to it and a one-line description. */
export function PageHead({ scope, when }: { scope: Scope; when: When }) {
  const c = COPY[scope];
  return (
    <div className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[24px]">{c.title}</h1>
        <WhenSwitch scope={scope} when={when} />
      </div>
      <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{when === "soon" ? c.soon : c.now}</p>
    </div>
  );
}

async function Resolved({ scope, searchParams }: { scope: Scope; searchParams: Promise<RawParams> }) {
  const raw = await searchParams;
  const w = Array.isArray(raw.when) ? raw.when[0] : raw.when;
  return <PageHead scope={scope} when={w === "soon" ? "soon" : "now"} />;
}

/** The title shows at once (prerendered, "Now"); the switch settles on the URL's view as soon as the search params are known. */
export function PageHeadSlot({ scope, searchParams }: { scope: Scope; searchParams: Promise<RawParams> }) {
  return (
    <Suspense fallback={<PageHead scope={scope} when="now" />}>
      <Resolved scope={scope} searchParams={searchParams} />
    </Suspense>
  );
}
