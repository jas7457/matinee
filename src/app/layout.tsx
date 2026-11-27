import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { ScoreTips } from "@/components/score-tips";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Matinee",
  description: "New movies you can watch at home tonight, with real ratings.",
  applicationName: "Matinee",
  // Installed on a phone (iOS "Add to Home Screen"): its own title and status bar style.
  appleWebApp: { capable: true, title: "Matinee", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // NO `apple-mobile-web-app-capable` meta (Next emits only the generic mobile-web-app-capable): that legacy tag puts the installed iPhone app in
  // the old "web clip" mode, where every link to another site is handed to the system default browser. With Chrome as the default that handoff
  // failed ("Safari cannot open the page because the address is invalid"): Google sign-in, Letterboxd, TMDB… Without it iOS uses the manifest
  // (modern web app): other sites open in an in-app browser sheet. Push still works (it needs the manifest's display: standalone).
};

// viewport-fit=cover lets the page draw under the notch / home indicator in the installed app; globals.css and the header add the safe-area padding.
export const viewport: Viewport = { themeColor: "#090d20", colorScheme: "dark", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${instrumentSerif.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col text-[15px] leading-[1.45]">
        {children}
        <ScoreTips />
        <PwaRegister />
      </body>
    </html>
  );
}
