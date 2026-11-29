import { SettingsBackLink, SettingsSidebar } from "@/components/account/settings-nav";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

/**
 * Settings shell (iOS Settings pattern). From 701px: a sticky sidebar of the five pages and the page on the right. Phones: `/settings` is a
 * list (settings/page.tsx), each page opens full width under a "‹ Settings" link. The shell is static; every page loads only its own data.
 */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex-1 pb-4">
        <div className="mx-auto w-full max-w-[1120px] min-[701px]:grid min-[701px]:grid-cols-[200px_minmax(0,1fr)] min-[701px]:gap-x-10 min-[701px]:pt-6 min-[1000px]:gap-x-14">
          <SettingsSidebar />
          <div className="@container min-w-0">
            <SettingsBackLink />
            {children}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
