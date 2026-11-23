import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { PALETTE_SCRIPT } from "@/lib/palettes";
import { PaletteSync } from "@/components/palette-sync";
import { ScoreTips } from "@/components/score-tips";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Matinee",
  description: "New movies you can watch at home tonight, with real ratings.",
};

export const viewport: Viewport = { themeColor: "#090d20", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The palette (data-palette) is set by the inline script before first paint; see src/lib/palettes.ts.
    <html lang="en" data-palette="midnight" suppressHydrationWarning className={`${geistSans.variable} ${instrumentSerif.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PALETTE_SCRIPT }} />
      </head>
      <body className="flex min-h-screen flex-col text-[15px] leading-[1.45]">
        {children}
        <PaletteSync />
        <ScoreTips />
      </body>
    </html>
  );
}
