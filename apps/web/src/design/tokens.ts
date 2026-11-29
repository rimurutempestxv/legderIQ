/**
 * Dreelio-Inspired "Atmospheric Light" Institutional Design Tokens
 * Extracted from live audit of https://dreelio.framer.website in Phase 1
 * and adapted for high-precision financial intelligence tables & evidence drawers.
 */

export const DREELIO_TOKENS = {
  colors: {
    inkPrimary: "#1a1615",
    inkBody: "#453f3d",
    inkMuted: "#757170",
    eyebrowSepia: "#614a44",
    surfacePure: "#ffffff",
    surfaceOffWhite: "#f9f8f8",
    surfaceAlabaster: "#f4f1ee",
    surfaceCream: "#f1ebe5",
    surfaceCoolPill: "#edeff0",
    borderHairline: "#e4e2e2",
    skyTop: "#9cc1e7",
    skyMid: "#e2ecf6",
    skyBottom: "#a7cbf2",
    sandWarm: "#eddfd0",
    accentBorderBlue: "#84b9ef",
  },
  gradients: {
    pageCanvas:
      "linear-gradient(180deg, #fafafa 0%, #f9f8f8 36%, #f4f1ee 45% 51%, #e2ecf6 73%, #a7cbf2 125%)",
    showcaseFrame: "linear-gradient(180deg, #9cc1e7 0%, #eddfd0 100%)",
  },
  shadows: {
    warmCard: "0 4px 50px rgba(97, 74, 68, 0.06)",
  },
  radii: {
    outerCard: "24px",
    workspacePanel: "20px",
    innerTile: "12px",
    pill: "9999px",
  },
  semanticBadges: {
    VERIFIED: { fg: "#0ea158", bg: "rgba(14, 161, 88, 0.10)", border: "rgba(14, 161, 88, 0.28)" },
    REPORTED: { fg: "#156cc2", bg: "rgba(21, 108, 194, 0.10)", border: "rgba(21, 108, 194, 0.28)" },
    ESTIMATED: { fg: "#cf8d13", bg: "rgba(207, 141, 19, 0.12)", border: "rgba(207, 141, 19, 0.30)" },
    RISK_SIGNAL: { fg: "#c9502e", bg: "rgba(201, 80, 46, 0.10)", border: "rgba(201, 80, 46, 0.30)" },
    UNAVAILABLE: { fg: "#757170", bg: "#f1ebe5", border: "#e4e2e2" },
  },
  typography: {
    displaySans: '"Open Runde", "Inter", system-ui, sans-serif',
    monoMetrics: '"Fragment Mono", ui-monospace, SFMono-Regular, monospace',
  },
} as const;
