/**
 * One block of a Settings page: title + hint on the left (stacked on top when the page column is narrow: container query on the Settings layout), controls on the right.
 * Add a new section anywhere on the page by wrapping its content in this.
 */
export function Section({ title, hint, children, id }: { title: string; hint?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="grid gap-x-10 gap-y-4 border-t border-line py-8 @min-[760px]:grid-cols-[220px_minmax(0,1fr)]">
      <div>
        <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">{title}</h2>
        {hint && <p className="mt-1.5 break-words text-[14px] leading-snug text-fg-3">{hint}</p>}
      </div>
      <div className="@container min-w-0">{children}</div>
    </section>
  );
}

/**
 * The page's H1 (Account, Browsing, …) in a row that is as tall as the Save button (44px), so the title doesn't jump between pages. The row never
 * wraps (the button keeps its place on the right at 320px too); the title shrinks and wraps onto two lines instead. `action` is
 * the right-aligned button (pages with a form); `below` is whatever belongs right under the row (status and error live regions).
 */
export function SettingsHeading({ children, action, below }: { children: React.ReactNode; action?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <>
      <div className="mb-1 mt-3 flex min-h-11 flex-nowrap items-center justify-between gap-x-3 min-[701px]:mt-0">
        <h1 className="min-w-0 flex-1 text-balance text-[22px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">{children}</h1>
        {action}
      </div>
      {below}
    </>
  );
}
