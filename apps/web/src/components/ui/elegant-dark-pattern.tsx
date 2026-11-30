"use client";

import type { ReactNode } from "react";

export interface DarkGradientBgProps {
  children: ReactNode;
  className?: string;
  /** Switches to an airy subtle pattern when user explicitly toggles Light mode; defaults to Dark. */
  variant?: "dark" | "light";
}

/**
 * Clean, institutional dark gradient background with subtle geometric grid,
 * radial atmospheric lighting, and fine texture engineered for liquid-glass overlays.
 */
export function DarkGradientBg({
  children,
  className,
  variant = "dark",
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
        backgroundColor: isDark ? "#06070a" : "#f6f6f4",
        backgroundImage: isDark
          ? [
              "radial-gradient(ellipse 80% 55% at 14% 8%, rgba(56, 114, 246, 0.20), transparent 60%)",
              "radial-gradient(ellipse 65% 50% at 86% 18%, rgba(16, 185, 129, 0.12), transparent 58%)",
              "radial-gradient(ellipse 70% 55% at 52% 96%, rgba(99, 102, 241, 0.14), transparent 62%)",
              "linear-gradient(180deg, #07090f 0%, #0a0d16 48%, #06080d 100%)",
            ].join(", ")
          : [
              "radial-gradient(ellipse 75% 50% at 15% 10%, rgba(59, 130, 246, 0.10), transparent 60%)",
              "radial-gradient(ellipse 60% 45% at 85% 85%, rgba(16, 185, 129, 0.08), transparent 60%)",
              "linear-gradient(180deg, #fafafa 0%, #f5f5f3 50%, #eef2f7 100%)",
            ].join(", "),
        backgroundAttachment: "fixed",
      }}
    >
      {/* Subtle architectural hairline grid pattern with soft radial vignette mask */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: -2,
          pointerEvents: "none",
          backgroundImage: isDark
            ? "linear-gradient(to right, rgba(255, 255, 255, 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.045) 1px, transparent 1px)"
            : "linear-gradient(to right, rgba(15, 23, 42, 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(15, 23, 42, 0.045) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse 90% 80% at 50% 35%, #000 35%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 90% 80% at 50% 35%, #000 35%, transparent 100%)",
        }}
      />

      {/* Micro-dot intersection sparkle layer for tactile depth */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: -1,
          pointerEvents: "none",
          backgroundImage: isDark
            ? "radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)"
            : "radial-gradient(rgba(15, 23, 42, 0.10) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          opacity: isDark ? 0.55 : 0.45,
          maskImage: "radial-gradient(ellipse 85% 75% at 25% 20%, #000 20%, transparent 90%)",
          WebkitMaskImage: "radial-gradient(ellipse 85% 75% at 25% 20%, #000 20%, transparent 90%)",
        }}
      />

      {/* Subtle fine grain SVG overlay preventing gradient banding */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: -1,
          pointerEvents: "none",
          opacity: isDark ? 0.035 : 0.02,
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
        }}
      />

      <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
    </div>
  );
}

export default DarkGradientBg;
