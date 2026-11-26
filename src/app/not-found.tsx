import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex flex-1 flex-col items-center justify-center py-24 text-center">
        <h1 className="font-serif text-6xl leading-none">Cut.</h1>
        <p className="mt-4 max-w-sm text-fg-2">That title isn’t in our reel. It may never have been listed, or it left every service.</p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          <Link href="/" className="btn btn-primary">
            Back to what’s on
          </Link>
          <Link href="/tv" className="btn btn-text">
            Browse TV
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
