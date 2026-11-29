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
 * The page's H1 (Account, Browsing, …) in a row that is as tall as the Save button, so the title doesn't jump between pages. `action` is
 * the right-aligned button (pages with a form); `below` is whatever belongs right under the row (status and error live regions).
 */
export function SettingsHeading({ children, action, below }: { children: React.ReactNode; action?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <>
      <div className="mb-1 mt-3 flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 min-[701px]:mt-0">
        <h1 className="min-w-0 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">{children}</h1>
        {action}
      </div>
      {below}
    </>
  );
}
