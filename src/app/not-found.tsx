import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex flex-1 flex-col items-center justify-center py-24 text-center">
        <h1 className="font-serif text-6xl leading-none">Cut.</h1>
        <p className="mt-4 max-w-sm text-fg-2">That movie isn’t in our reel. It may never have been listed, or it left every service.</p>
        <Link href="/" className="mt-7 inline-flex h-[46px] items-center rounded-[13px] bg-accent px-5 font-semibold text-on-accent transition-[filter] hover:brightness-110">
          Back to what’s on
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
