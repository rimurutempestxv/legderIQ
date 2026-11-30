"use client";

import type { ReactNode } from "react";

export interface DarkGradientBgProps {
  children: ReactNode;
  className?: string;
  /** Warm paper-editorial canvas by default ("light"), with matte charcoal ("dark") companion. */
  variant?: "dark" | "light";
}

/**
 * Architectural editorial canvas background tuned for floating paper surfaces,
 * whisper-soft shadow cards, and liquid-glass navigation chrome.
 */
export function DarkGradientBg({
  children,
  className,
  variant = "light",
}: DarkGradientBgProps) {
  const isDark = variant === "dark";

  return (
    <div
      className={className}
      style={{
        position: "relative",
        minHeight: "100vh",
        width: "100%",
        isolation: "isolate",
        backgroundColor: isDark ? "#111110" : "#f5f5f3",
        backgroundImage: isDark
          ? [
              "radial-gradient(ellipse 75% 50% at 18% 6%, rgba(255, 255, 255, 0.045), transparent 58%)",
              "radial-gradient(ellipse 55% 45% at 88% 14%, rgba(52, 211, 153, 0.045), transparent 55%)",
              "linear-gradient(180deg, #121211 0%, #10100f 55%, #0e0e0d 100%)",
            ].join(", ")
          : [
              "radial-gradient(ellipse 70% 45% at 20% 0%, rgba(255, 255, 255, 0.9), transparent 60%)",
              "radial-gradient(ellipse 55% 40% at 86% 12%, rgba(21, 128, 61, 0.035), transparent 58%)",
              "linear-gradient(180deg, #f7f7f5 0%, #f4f4f1 55%, #f1f1ee 100%)",
            ].join(", "),
        backgroundAttachment: "fixed",
      }}
    >
      {/* Whisper-subtle micro-dot texture */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: -2,
          pointerEvents: "none",
          backgroundImage: isDark
            ? "radial-gradient(rgba(255, 255, 255, 0.075) 1px, transparent 1px)"
            : "radial-gradient(rgba(20, 20, 19, 0.065) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          opacity: isDark ? 0.5 : 0.55,
          maskImage: "radial-gradient(ellipse 90% 80% at 50% 25%, #000 25%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 90% 80% at 50% 25%, #000 25%, transparent 100%)",
        }}
      />

      {/* Fine paper grain overlay */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: -1,
          pointerEvents: "none",
          opacity: isDark ? 0.03 : 0.018,
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
        }}
      />

      <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
    </div>
  );
}

export default DarkGradientBg;
