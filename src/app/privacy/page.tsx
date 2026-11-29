import type { Metadata } from "next";
import Link from "next/link";
import { ContactSection } from "@/components/contact-line";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy · Matinee" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="December 1, 2026">
      <p>
        Matinee is a small, non-commercial site for finding new movies you can watch at home. You can browse it without an account. This page
        explains what we keep if you sign in.
      </p>
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong className="text-fg">From Google or Apple when you sign in:</strong> your name, email address and profile picture, and nothing
            else from your account (we ask for no other permissions, and we never see your password). Your name and picture are shown on your profile
            (you can change your display name in Settings); your email address identifies your account and is never shown to other people. This is
            stored in our database (Neon) for as long as you have an account, and it is deleted with it.
          </li>
          <li>
            <strong className="text-fg">What you add:</strong> the movies you put on your shelves (want to watch, watching, watched) and when, your
            ratings and reviews, your display name and username, your friends and friend requests, and your settings (services, languages, score minimums).
          </li>
          <li>
            <strong className="text-fg">Push notifications (only if you turn them on):</strong> for each device you enable, a push subscription: an address
            at your browser&apos;s push service (Google, Apple, Mozilla or Microsoft) plus encryption keys, and a short device label such as &ldquo;iPhone &middot; Safari&rdquo;.
            It is used only to send you the notifications you chose, and it is never shown to anyone else. Turn it off for a device, or remove a device, in{" "}
            <Link href="/settings/notifications" className="text-fg underline underline-offset-[3px]">
              Settings &rarr; Notifications
            </Link>
            ; subscriptions are also deleted when a device stops accepting them, and with your account. The push service sees that a message was sent to the
            device and its encrypted content, as with any web push.
          </li>
          <li>
            <strong className="text-fg">Technical data:</strong> a session cookie that keeps you signed in, a preferences cookie for your filter
            defaults, and your IP address for a short time to limit abuse (rate limiting).
          </li>
        </ul>
      </section>
      <section>
        <h2>How we use it</h2>
        <ul>
          <li>To run your account: show your shelves, ratings, reviews and settings, and notify you when a movie you want to watch starts streaming.</li>
          <li>Each review has a visibility you choose (only you, friends, or everyone). Who can see your shelves and ratings is up to you too (Settings → Privacy).</li>
          <li>We don&apos;t sell or share your data (including what we get from Google or Apple), show ads, or use it for tracking or marketing. It is shared only with the services that run the site, listed below.</li>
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
          <Link href="/settings/account" className="text-fg underline underline-offset-[3px]">
            Settings
          </Link>
          (Delete account, at the bottom of the page; you confirm once and it happens immediately). That permanently removes your account and
          profile (name, email, picture), sessions, shelves, ratings, reviews, settings, friendships, notifications, the lists you own and push
          subscriptions. Movies you added to someone else&apos;s list stay on their list, no longer linked to you. Backups held by our database host can
          take a little longer to expire.
        </p>
      </section>
      <ContactSection />
    </LegalPage>
  );
}
