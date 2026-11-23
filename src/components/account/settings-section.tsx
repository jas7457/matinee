/**
 * One block of the Settings page: title + hint on the left (stacked on top on phones), controls on the right.
 * Add a new section anywhere on the page by wrapping its content in this.
 */
export function Section({ title, hint, children, id }: { title: string; hint?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="grid gap-x-12 gap-y-4 border-t border-line py-8 min-[901px]:grid-cols-[240px_minmax(0,1fr)]">
      <div>
        <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">{title}</h2>
        {hint && <p className="mt-1.5 break-words text-[14px] leading-snug text-fg-3">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
