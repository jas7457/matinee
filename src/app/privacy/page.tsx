import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { TV_ENABLED } from "@/lib/features";

export const metadata: Metadata = { title: "Privacy · Matinee" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="November 23, 2026">
      <p>
        Matinee is a small, non-commercial site for finding new movies you can watch at home. You can browse it without an account. This page
        explains what we keep if you sign in.
      </p>
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong className="text-fg">From Google or Apple when you sign in:</strong> your name, email address and profile picture. We never see
            your password.
          </li>
          <li>
            <strong className="text-fg">What you add:</strong> the movies you put on your shelves (want to watch, watching, watched) and when, your
            ratings and reviews, your display name and username, your friends and friend requests, and your settings (services, languages, score minimums).
          </li>
          <li>
            <strong className="text-fg">Technical data:</strong> a session cookie that keeps you signed in, a preferences cookie for your filter
            defaults, {TV_ENABLED ? "a small cookie that remembers whether you last browsed Movies or TV, " : ""}and your IP address for a short time to limit abuse (rate limiting).
          </li>
        </ul>
      </section>
      <section>
        <h2>How we use it</h2>
        <ul>
          <li>To run your account: show your shelves, ratings, reviews and settings, and notify you when a movie you want to watch starts streaming.</li>
          <li>Each review has a visibility you choose (only you, friends, or everyone). Who can see your shelves and ratings is up to you too (Settings → Privacy).</li>
          <li>We don&apos;t sell your data, show ads, or use it for tracking or marketing.</li>
        </ul>
      </section>
      <section>
        <h2>Who else is involved</h2>
        <ul>
          <li>Google or Apple, to sign you in.</li>
          <li>Vercel (hosting) and Neon (database), which store and serve the site.</li>
          <li>Movie posters load from The Movie Database (TMDB); trailers play through YouTube&apos;s privacy-enhanced player when you press play.</li>
        </ul>
      </section>
      <section>
        <h2>Deleting your data</h2>
        <p>
          You can delete your account at any time in{" "}
          <Link href="/settings" className="text-fg underline underline-offset-[3px]">
            Settings
          </Link>
          . This permanently removes your account, shelves, ratings, reviews and settings.
        </p>
      </section>
    </LegalPage>
  );
}
