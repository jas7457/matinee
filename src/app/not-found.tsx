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
        <Link href="/" className="btn btn-primary mt-7">
          Back to what’s on
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
