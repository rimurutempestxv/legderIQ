"use client";

import { DREELIO_TOKENS } from "@/design/tokens";

export type VerificationStatusKey = keyof typeof DREELIO_TOKENS.semanticBadges;

export function VerificationBadge({ status }: { status: string }) {
  const key = (status in DREELIO_TOKENS.semanticBadges ? status : "UNAVAILABLE") as VerificationStatusKey;
  const style = DREELIO_TOKENS.semanticBadges[key];

  return (
    <span
      className="font-mono-data"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 9999,
        fontSize: 10.5,
        fontWeight: 600,
        letterSpacing: "0.04em",
        color: style.fg,
        backgroundColor: style.bg,
        border: `1px solid ${style.border}`,
        whiteSpace: "nowrap",
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 9999,
          backgroundColor: style.fg,
          flexShrink: 0,
        }}
      />
      {status}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: string }) {
  const palette: Record<string, { fg: string; bg: string; border: string }> = {
    COMPLETED: DREELIO_TOKENS.semanticBadges.VERIFIED,
    COMPLETED_WITH_GAPS: DREELIO_TOKENS.semanticBadges.ESTIMATED,
    FAILED: DREELIO_TOKENS.semanticBadges.RISK_SIGNAL,
    QUEUED: DREELIO_TOKENS.semanticBadges.UNAVAILABLE,
    PLANNING: DREELIO_TOKENS.semanticBadges.REPORTED,
    PURCHASING_INTELLIGENCE: DREELIO_TOKENS.semanticBadges.REPORTED,
    NORMALIZING: DREELIO_TOKENS.semanticBadges.REPORTED,
    CALCULATING: DREELIO_TOKENS.semanticBadges.REPORTED,
  };
  const s = palette[status] ?? DREELIO_TOKENS.semanticBadges.UNAVAILABLE;

  return (
    <span
      className="font-mono-data"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 12px",
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        color: s.fg,
        backgroundColor: s.bg,
        border: `1px solid ${s.border}`,
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 9999, backgroundColor: s.fg }} />
      {status.replace(/_/g, " ")}
    </span>
  );
}
