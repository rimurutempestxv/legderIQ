import type { Metadata } from "next";
import { Inter, Fragment_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const fragmentMono = Fragment_Mono({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "VeriLedger — Evidence-Backed Crypto Financial Intelligence",
  description:
    "Institutional cryptocurrency financial intelligence platform powered by autonomous Telegraph Protocol verification, deterministic decimal.js accounting, and auditable on-chain receipts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fragmentMono.variable}`}>
      <body className="dreelio-canvas antialiased text-[#1a1615] min-h-screen selection:bg-[#9cc1e7]/40">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
