import type { Metadata } from "next";
import { MediaDock } from "./_components/media-dock";

export const metadata: Metadata = { title: "Matinee · TV (design lab)", robots: { index: false, follow: false } };

/**
 * The media dock lives in the layout, not in the pages: it stays mounted when you switch between Movies and TV (so its
 * highlight glides across), and every page gets room under its footer so the dock never covers the credits.
 */
export default function WildcardLayout({ children }: LayoutProps<"/tv-lab/wildcard">) {
  return (
    <>
      {children}
      <div aria-hidden className="h-[84px] shrink-0" />
      <MediaDock />
    </>
  );
}
