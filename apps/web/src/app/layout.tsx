import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono, Manrope } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-glass",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LedgerIQ — Evidence-Backed Crypto Financial Intelligence",
  description:
    "Institutional cryptocurrency financial intelligence platform powered by autonomous Telegraph Protocol verification, read-only Mainnet viem reads, and deterministic decimal.js accounting.",
  openGraph: {
    title: "LedgerIQ — Evidence-Backed Crypto Financial Intelligence",
    description:
      "Auditable token income statements, read-only Ethereum Mainnet supply & proxy audits, and cryptographic Telegraph Protocol verification.",
    images: [{ url: "/logos/ledgeriq-lockup.png", width: 1200, height: 504, alt: "LedgerIQ" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "LedgerIQ — Evidence-Backed Crypto Financial Intelligence",
    images: ["/logos/ledgeriq-lockup.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${manrope.variable} ${jetbrainsMono.variable}`}>
      <body data-theme="light">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
