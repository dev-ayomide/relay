import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { PRODUCT } from "@/lib/brand";
import { VariantProvider } from "@/components/lab/VariantProvider";
import { DesignLab } from "@/components/lab/DesignLab";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const instrument = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: `${PRODUCT} — your distribution agent`,
  description: "An AI agent that runs distribution for your product.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" className={`${geistSans.variable} ${geistMono.variable} ${instrument.variable} h-full antialiased`}>
      <body className="h-full font-sans text-[14px] leading-[1.45]">
        <VariantProvider>
          {children}
          <DesignLab />
        </VariantProvider>
      </body>
    </html>
  );
}
