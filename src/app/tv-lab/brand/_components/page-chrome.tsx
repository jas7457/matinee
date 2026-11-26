import { ChevronDown } from "@/components/icons";

/** Page title, optional Now / Coming soon switch (static) and a line of description: the site's PageHead. */
export function PageTitle({ title, blurb, switcher }: { title: string; blurb: string; switcher?: [string, string] }) {
  return (
    <div className="wrap pb-5 pt-3 max-[700px]:pb-4 max-[700px]:pt-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[24px]">{title}</h1>
        {switcher && (
          <div role="radiogroup" aria-label="View" className="inline-flex rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]">
            {switcher.map((l, i) => (
              <button key={l} type="button" role="radio" aria-checked={i === 0} className={`h-[30px] whitespace-nowrap rounded-[9px] px-3.5 text-[13px] font-medium ${i === 0 ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2 hover:text-fg"}`}>
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{blurb}</p>
    </div>
  );
}

/** The site's sticky pill filter bar (static here): inverted when active, count and sort on the right. */
export function FilterBar({ pills, count, noun, sort = "Newest" }: { pills: { label: string; active?: boolean }[]; count: number; noun: string; sort?: string }) {
  const pill = "flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150";
  return (
    <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
          {pills.map((p) => (
            <button key={p.label} type="button" aria-haspopup="dialog" className={`${pill} ${p.active ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}>
              {p.label}
              <ChevronDown className={`size-3 ${p.active ? "opacity-70" : "text-fg-3"}`} />
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{count}</b> {noun}
          </span>
          <button type="button" aria-haspopup="dialog" className={`${pill} bg-white/[0.07] text-fg hover:bg-white/[0.11]`}>
            {sort}
            <ChevronDown className="size-3 text-fg-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
