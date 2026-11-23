import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** Simple text page (privacy, terms, credits). Server component, static. */
export function LegalPage({ title, updated, children }: { title: string; updated?: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-8">
        <article className="max-w-[680px] pt-4 min-[701px]:pt-6">
          <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">{title}</h1>
          {updated && <p className="mt-1 text-[13px] text-fg-3">Last updated {updated}</p>}
          <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-fg-2 [&_h2]:mb-2 [&_h2]:text-[17px] [&_h2]:font-semibold [&_h2]:text-fg [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
            {children}
          </div>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
