"use client";

import { X, ShieldCheck, Server, Hash, AlertTriangle, FileJson } from "lucide-react";
import type { EvidenceRecordDto } from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";

interface EvidenceDrawerProps {
  record: EvidenceRecordDto | null;
  onClose: () => void;
}

export function EvidenceDrawer({ record, onClose }: EvidenceDrawerProps) {
  if (!record) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        backgroundColor: "rgba(26, 22, 21, 0.28)",
        backdropFilter: "blur(6px)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 95vw)",
          height: "100%",
          background: "#ffffff",
          borderLeft: "1px solid #e4e2e2",
          boxShadow: "-12px 0 48px rgba(97, 74, 68, 0.14)",
          padding: 28,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
              EVIDENCE CENTRE INSPECTOR
            </div>
            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", color: "#1a1615" }}>
              {record.metricName}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close evidence drawer"
            className="btn-pill-light"
            style={{ padding: "8px 10px" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Verification & Value Hero Box */}
        <div
          style={{
            background: "linear-gradient(180deg, #f4f1ee 0%, #f9f8f8 100%)",
            border: "1px solid #e4e2e2",
            borderRadius: 18,
            padding: 18,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <VerificationBadge status={record.verificationStatus} />
            <span className="font-mono-data" style={{ fontSize: 11.5, color: "#757170" }}>
              Confidence: {record.confidenceLevel}
              {record.confidenceScore ? ` (${(Number(record.confidenceScore) * 100).toFixed(0)}%)` : ""}
            </span>
          </div>
          <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.03em", color: "#1a1615" }}>
            {record.observedValue ?? record.observedText ?? "UNAVAILABLE"}
            <span style={{ fontSize: 13, fontWeight: 500, color: "#757170", marginLeft: 8 }}>
              {record.currency ?? record.unit}
            </span>
          </div>
          {record.observedText && record.observedValue && (
            <div className="font-mono-data" style={{ fontSize: 12, color: "#453f3d" }}>
              {record.observedText}
            </div>
          )}
        </div>

        {/* Provenance Metadata Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <MetaTile icon={<ShieldCheck size={14} />} label="Data Source" value={record.dataSource} />
          <MetaTile icon={<Server size={14} />} label="Operator Host" value={record.operatorHost ?? "n/a"} mono />
          <MetaTile
            icon={<Hash size={14} />}
            label="Telegraph Intent"
            value={record.telegraphIntent ?? "Direct Baseline / RPC"}
            mono
          />
          <MetaTile
            icon={<ShieldCheck size={14} />}
            label="Independent Operators"
            value={`${record.independentCorroborationCount} distinct operator(s)`}
          />
          <MetaTile
            icon={<Hash size={14} />}
            label="Receipt / Proof Ref"
            value={record.receiptRef ?? "n/a"}
            mono
            fullWidth
          />
          <MetaTile
            icon={<Hash size={14} />}
            label="Observed UTC Timestamp"
            value={new Date(record.requestedAt).toISOString()}
            mono
            fullWidth
          />
        </div>

        {/* Limitations */}
        {record.limitations && (
          <div
            style={{
              background: "rgba(207, 141, 19, 0.08)",
              border: "1px solid rgba(207, 141, 19, 0.25)",
              borderRadius: 14,
              padding: 14,
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
            }}
          >
            <AlertTriangle size={16} color="#cf8d13" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 13, color: "#453f3d", lineHeight: 1.5 }}>
              <strong style={{ color: "#1a1615" }}>Methodology & Limitations: </strong>
              {record.limitations}
            </div>
          </div>
        )}

        {/* Raw Unmodified Snapshot */}
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <FileJson size={14} color="#614a44" />
            <span className="font-mono-eyebrow">RAW PRESERVED SNAPSHOT</span>
          </div>
          <pre
            className="font-mono-data"
            style={{
              margin: 0,
              padding: 14,
              borderRadius: 14,
              background: "#1a1615",
              color: "#f4f1ee",
              fontSize: 11.5,
              lineHeight: 1.55,
              overflowX: "auto",
              maxHeight: 260,
            }}
          >
            {JSON.stringify(record.rawSnapshot ?? {}, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}

function MetaTile({
  icon,
  label,
  value,
  mono,
  fullWidth,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
  fullWidth?: boolean;
}) {
  return (
    <div
      className="dreelio-inner"
      style={{
        padding: 12,
        gridColumn: fullWidth ? "1 / -1" : undefined,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#757170", fontSize: 11, marginBottom: 4 }}>
        {icon}
        <span className="font-mono-eyebrow" style={{ fontSize: 10 }}>
          {label}
        </span>
      </div>
      <div
        className={mono ? "font-mono-data" : undefined}
        style={{
          fontSize: 12.5,
          fontWeight: 500,
          color: "#1a1615",
          wordBreak: "break-all",
        }}
      >
        {value}
      </div>
    </div>
  );
}
