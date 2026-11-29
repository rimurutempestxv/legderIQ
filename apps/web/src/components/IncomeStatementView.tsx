"use client";

import { useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Info, FileSearch, ShieldAlert } from "lucide-react";
import {
  formatFinancialValue,
  type EvidenceRecordDto,
  type IncomeMetricDto,
  type IncomeStatementResponse,
} from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";

interface IncomeStatementViewProps {
  statement: IncomeStatementResponse;
  evidence: EvidenceRecordDto[];
  onInspectEvidence: (record: EvidenceRecordDto) => void;
}

export function IncomeStatementView({
  statement,
  evidence,
  onInspectEvidence,
}: IncomeStatementViewProps) {
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");
  const [expandedTooltipKey, setExpandedTooltipKey] = useState<string | null>(null);

  if (!statement.ready || !statement.metrics) {
    return (
      <div className="dreelio-card" style={{ padding: 32, textAlign: "center", color: "#757170" }}>
        Computing deterministic decimal.js Token Income Statement...
      </div>
    );
  }

  const byKey = new Map(statement.metrics.map((m) => [m.metricKey, m]));
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));

  const findEvidenceForMetric = (m?: IncomeMetricDto): EvidenceRecordDto | null => {
    if (!m) return null;
    for (const id of m.evidenceIds) {
      const found = evidenceById.get(id);
      if (found) return found;
    }
    return evidence.find((e) => e.metricKey === m.metricKey) ?? null;
  };

  const kpiCards = [
    byKey.get("gross_protocol_fees_30d"),
    byKey.get("net_protocol_revenue_30d"),
    byKey.get("protocol_take_rate_pct"),
    byKey.get("evidence_confidence_score"),
  ].filter(Boolean) as IncomeMetricDto[];

  const rawSeries = statement.series?.[granularity] ?? [];
  const chartData = rawSeries.map((r) => ({
    period: r.periodKey,
    grossFees: r.grossFeesUsd ? Number(r.grossFeesUsd) : 0,
    netRevenue: r.netRevenueUsd ? Number(r.netRevenueUsd) : 0,
  }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      {/* Dreelio 4-Up KPI Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
        }}
      >
        {kpiCards.map((kpi) => {
          const ev = findEvidenceForMetric(kpi);
          return (
            <button
              key={kpi.metricKey}
              type="button"
              onClick={() => ev && onInspectEvidence(ev)}
              className="dreelio-card"
              style={{
                padding: 20,
                textAlign: "left",
                cursor: ev ? "pointer" : "default",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                transition: "transform 140ms ease, border-color 140ms ease",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span className="font-mono-eyebrow" style={{ fontSize: 10.5 }}>
                  {kpi.metricLabel}
                </span>
              </div>
              <div
                className="tabular-nums"
                style={{
                  fontSize: 28,
                  fontWeight: 600,
                  letterSpacing: "-0.03em",
                  color: kpi.value ? "#1a1615" : "#757170",
                }}
              >
                {formatFinancialValue(kpi.value, kpi.unit)}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <VerificationBadge status={kpi.verificationStatus} />
                {ev && (
                  <span style={{ fontSize: 11.5, color: "#156cc2", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <FileSearch size={12} /> Evidence
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Dreelio Gradient-Framed Revenue & Gross Fees Chart */}
      <div
        className="dreelio-hero-frame"
        style={{ padding: 20, borderRadius: 24 }}
      >
        <div className="dreelio-card" style={{ padding: 22, borderRadius: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 18,
            }}
          >
            <div>
              <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                HISTORICAL REVENUE &amp; GROSS FEES ({statement.protocolName})
              </div>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: "-0.02em" }}>
                Gross Protocol Fees vs. Net Protocol Revenue (USD)
              </h3>
            </div>

            {/* Dreelio Segmented Pill Switcher */}
            <div
              style={{
                display: "inline-flex",
                background: "#f4f1ee",
                padding: 4,
                borderRadius: 9999,
                border: "1px solid #e4e2e2",
              }}
            >
              {(["daily", "weekly", "monthly"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  style={{
                    border: "none",
                    borderRadius: 9999,
                    padding: "6px 14px",
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    textTransform: "capitalize",
                    background: granularity === g ? "#1a1615" : "transparent",
                    color: granularity === g ? "#ffffff" : "#453f3d",
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {chartData.length > 0 ? (
            <div style={{ width: "100%", height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 6, bottom: 0 }}>
                  <defs>
                    <linearGradient id="grossFeesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#156cc2" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#156cc2" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="netRevFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0ea158" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#0ea158" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#edeae7" />
                  <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#757170" }} minTickGap={24} />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#757170" }}
                    tickFormatter={(v: number) =>
                      v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `$${(v / 1_000).toFixed(0)}k` : `$${v}`
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 14,
                      border: "1px solid #e4e2e2",
                      boxShadow: "0 4px 24px rgba(97,74,68,0.1)",
                      fontSize: 12.5,
                    }}
                    formatter={(val: unknown, name: string) => [
                      `$${Number(val ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
                      name === "grossFees" ? "Gross Protocol Fees" : "Net Protocol Revenue",
                    ]}
                  />
                  <Legend
                    formatter={(value) =>
                      value === "grossFees" ? "Gross Protocol Fees (REPORTED)" : "Net Protocol Revenue (REPORTED)"
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="grossFees"
                    stroke="#156cc2"
                    strokeWidth={2}
                    fill="url(#grossFeesFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="netRevenue"
                    stroke="#0ea158"
                    strokeWidth={2}
                    fill="url(#netRevFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{ padding: 40, textAlign: "center", color: "#757170", fontSize: 14 }}>
              No historical DefiLlama time series available for this protocol.
            </div>
          )}
        </div>
      </div>

      {/* Complete Token Income Statement Accounting Table */}
      <div className="dreelio-card" style={{ overflow: "hidden" }}>
        <div style={{ padding: "18px 22px", borderBottom: "1px solid #e4e2e2", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
              DETERMINISTIC DECIMAL.JS INCOME STATEMENT
            </div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              Full Protocol Financial Metrics &amp; Accounting Transparency
            </h3>
          </div>
          <span className="font-mono-data" style={{ fontSize: 11.5, color: "#757170" }}>
            Click any metric&apos;s Evidence button to inspect raw source &amp; receipt
          </span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="dreelio-table">
            <thead>
              <tr>
                <th>Financial Metric</th>
                <th style={{ textAlign: "right" }}>Value</th>
                <th>Status</th>
                <th>Source Class</th>
                <th>Window</th>
                <th style={{ textAlign: "right" }}>Proof &amp; Formula</th>
              </tr>
            </thead>
            <tbody>
              {statement.metrics.map((m) => {
                const ev = findEvidenceForMetric(m);
                const isOpen = expandedTooltipKey === m.metricKey;
                return (
                  <tr key={m.metricKey}>
                    <td>
                      <div style={{ fontWeight: 600, color: "#1a1615" }}>{m.metricLabel}</div>
                      <div style={{ fontSize: 12, color: "#757170", marginTop: 2 }}>{m.definition}</div>
                      {isOpen && (
                        <div
                          className="dreelio-inner"
                          style={{ marginTop: 8, padding: 10, fontSize: 12, color: "#453f3d", lineHeight: 1.5 }}
                        >
                          <div>
                            <strong>Formula:</strong> <code className="font-mono-data">{m.formula}</code>
                          </div>
                          {m.assumptions && (
                            <div style={{ marginTop: 4 }}>
                              <strong>Assumptions:</strong> {m.assumptions}
                            </div>
                          )}
                          {m.limitations && (
                            <div style={{ marginTop: 4, color: "#614a44" }}>
                              <strong>Limitations:</strong> {m.limitations}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td
                      className="tabular-nums font-mono-data"
                      style={{
                        textAlign: "right",
                        fontWeight: 600,
                        fontSize: 14,
                        color: m.value ? "#1a1615" : "#757170",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {formatFinancialValue(m.value, m.unit)}
                    </td>
                    <td>
                      <VerificationBadge status={m.verificationStatus} />
                    </td>
                    <td className="font-mono-data" style={{ fontSize: 12, color: "#453f3d" }}>
                      {m.sourceClassification}
                    </td>
                    <td className="font-mono-data" style={{ fontSize: 11.5, color: "#757170" }}>
                      {m.windowType}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn-pill-light"
                          style={{ padding: "5px 10px", fontSize: 12 }}
                          onClick={() => setExpandedTooltipKey(isOpen ? null : m.metricKey)}
                        >
                          <Info size={13} /> Formula
                        </button>
                        {ev && (
                          <button
                            type="button"
                            className="btn-pill-dark"
                            style={{ padding: "5px 12px", fontSize: 12 }}
                            onClick={() => onInspectEvidence(ev)}
                          >
                            <FileSearch size={13} /> Inspect
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Accounting Disclosures */}
      {statement.accountingDisclosures && statement.accountingDisclosures.length > 0 && (
        <div className="dreelio-bento" style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <ShieldAlert size={16} color="#614a44" />
            <span className="font-mono-eyebrow">MANDATORY ACCOUNTING DISCLOSURES</span>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, color: "#453f3d", fontSize: 13.5, lineHeight: 1.65 }}>
            {statement.accountingDisclosures.map((d, idx) => (
              <li key={idx}>{d}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
