import type { Metadata } from "next";
import { LinkLab } from "@/components/pwa/link-lab";
import { configuredProviders, siteUrl } from "@/lib/auth-config";
import { demoAuthorizeUrl } from "@/lib/link-lab";

// Unlisted diagnostic (no links from the site except a quiet one on /credits, no sitemap); nothing secret and no sign-in needed.
export const metadata: Metadata = { title: "Link lab · Matinee", robots: { index: false, follow: false } };

export default function LinkLabPage() {
  const google = configuredProviders().includes("google");
  return <LinkLab googleConfigured={google} oauthUrl={demoAuthorizeUrl(google ? process.env.GOOGLE_CLIENT_ID : undefined, siteUrl())} />;
}
