import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { PushPrompt } from "@/components/pwa/push-prompt";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { ScoreTips } from "@/components/score-tips";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Matinee",
  description: "New movies you can watch at home tonight, with real ratings.",
};

/**
 * The install / home-screen tags are written straight into <head>, NOT through `metadata`. Pages with a dynamic `generateMetadata`
 * (titles from the DB or the query string) make Next stream ALL metadata into <body> after the shell, and Safari's "Add to Home Screen"
 * then misses the app name and falls back to the page title ("Movies at Home · Matinee" → the icon was named "Movies at Home").
 * Here they are always in the first bytes of <head>, on every page. (No legacy `apple-mobile-web-app-capable`: the manifest's
 * display: standalone makes it a modern web app.)
 */
function InstallHead() {
  return (
    <>
      <link rel="manifest" href="/manifest.webmanifest" />
      <meta name="application-name" content="Matinee" />
      <meta name="apple-mobile-web-app-title" content="Matinee" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
      <link rel="icon" href="/icons/icon-192.png" sizes="192x192" type="image/png" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
    </>
  );
}

// viewport-fit=cover lets the page draw under the notch / home indicator in the installed app; globals.css and the header add the safe-area padding.
export const viewport: Viewport = { themeColor: "#090d20", colorScheme: "dark", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${instrumentSerif.variable} antialiased`}>
      <head>
        <InstallHead />
      </head>
      <body className="flex min-h-dvh flex-col text-[15px] leading-[1.45]">
        {children}
        <ScoreTips />
        <PwaRegister />
        <PushPrompt />
      </body>
    </html>
  );
}
