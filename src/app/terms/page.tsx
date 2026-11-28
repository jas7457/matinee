import type { Metadata } from "next";
import Link from "next/link";
import { ContactSection } from "@/components/contact-line";
import { LegalPage } from "@/components/legal-page";
import { MIN_AGE } from "@/lib/site";

export const metadata: Metadata = { title: "Terms · Matinee" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms" updated="December 1, 2026">
      <p>Matinee is a free, non-commercial hobby site. By using it you agree to these simple terms.</p>
      <section>
        <h2>Who can use it</h2>
        <p>You must be at least {MIN_AGE} years old to create an account. Browsing without an account is open to everyone.</p>
      </section>
      <section>
        <h2>The information on the site</h2>
        <p>
          Movie details, release dates, scores and where-to-watch information come from third parties (TMDB, JustWatch, MDBList and Movie of the
          Night) and may be incomplete, out of date or wrong. Check the streaming service before you pay for anything.
        </p>
      </section>
      <section>
        <h2>Your account and content</h2>
        <ul>
          <li>You&apos;re responsible for what you write in reviews and your profile. Don&apos;t post anything illegal, hateful or that isn&apos;t yours to share.</li>
          <li>We may remove content or accounts that break these rules or abuse the site.</li>
          <li>You can delete your account at any time in Settings.</li>
        </ul>
      </section>
      <section>
        <h2>No warranty</h2>
        <p>The site is provided as is, without any guarantee that it will be available or error-free.</p>
      </section>
      <ContactSection />
      <p>
        See also our{" "}
        <Link href="/privacy" className="text-fg underline underline-offset-[3px]">
          privacy page
        </Link>
        .
      </p>
    </LegalPage>
  );
}
