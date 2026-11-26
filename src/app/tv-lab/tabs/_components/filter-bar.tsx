import { ChevronDown } from "./icons";

const pill = "flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/[0.07] pl-3.5 pr-3 text-sm font-medium text-fg";

/** The sticky pill filter bar (static in the mockup): the same pills as the real page, with the ones that fit TV. */
export function FilterBar({ pills, sort, count, noun }: { pills: string[]; sort: string; count: number; noun: string }) {
  return (
    <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
          {pills.map((p) => (
            <span key={p} className={pill}>
              {p}
              <ChevronDown className="size-3 text-fg-3" />
            </span>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{count}</b> {noun}
          </span>
          <span className={pill}>
            {sort}
            <ChevronDown className="size-3 text-fg-3" />
          </span>
        </div>
      </div>
    </div>
  );
}
