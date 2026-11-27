import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { ExternalLinks } from "@/components/pwa/external-links";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { ScoreTips } from "@/components/score-tips";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Matinee",
  description: "New movies you can watch at home tonight, with real ratings.",
  applicationName: "Matinee",
  // Installed on a phone (iOS "Add to Home Screen"): its own title, a translucent status bar over the page (the header pads for the notch / status bar).
  appleWebApp: { capable: true, title: "Matinee", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // iOS only reads the apple- name for "open as an app"; Next emits the generic mobile-web-app-capable one.
  other: { "apple-mobile-web-app-capable": "yes" },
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
        <ExternalLinks />
      </body>
    </html>
  );
}
