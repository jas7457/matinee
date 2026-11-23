import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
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
    <html lang="en" className={`${geistSans.variable} ${instrumentSerif.variable} antialiased`}>
      <body className="flex min-h-screen flex-col text-[15px] leading-[1.45]">
        {children}
        <ScoreTips />
      </body>
    </html>
  );
}
