"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  FileSearch,
  FileText,
  Radio,
  Receipt,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  apiClient,
  formatFinancialValue,
  type EvidenceRecordDto,
  type ResearchJobSummary,
} from "@/lib/api";
import { JobStatusBadge, VerificationBadge } from "./StatusBadge";
import { IncomeStatementView } from "./IncomeStatementView";
import { EvidenceDrawer } from "./EvidenceDrawer";

const PIPELINE_STAGES = [
  "QUEUED",
  "PLANNING",
  "PURCHASING_INTELLIGENCE",
  "NORMALIZING",
  "CALCULATING",
  "COMPLETED",
] as const;

type WorkspaceTabKey =
  | "income"
  | "evidence"
  | "wash"
  | "supply"
  | "telegraph"
  | "report";

interface WorkspaceTabsProps {
  jobId: string;
  initialTab?: WorkspaceTabKey;
}

export function WorkspaceTabs({ jobId, initialTab = "income" }: WorkspaceTabsProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<WorkspaceTabKey>(initialTab);
  const [inspectedEvidence, setInspectedEvidence] = useState<EvidenceRecordDto | null>(null);
  const [sseLog, setSseLog] = useState<Array<{ id: string; type: string; text: string; time: string }>>([]);
  const [sseConnected, setSseConnected] = useState(false);

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => apiClient.getJob(jobId),
    refetchInterval: (q) => {
      const status = q.state.data?.job.status;
      if (!status || ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(status)) return false;
      return 2000; // Polling fallback alongside SSE
    },
  });

  const job: ResearchJobSummary | undefined = jobQuery.data?.job;
  const isTerminal = Boolean(job && ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(job.status));

  // Real-time Server-Sent Events (SSE) subscription
  useEffect(() => {
    setSseLog([]);
    const es = new EventSource(apiClient.getJobEventsUrl(jobId));
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const handleEvent = (type: string) => (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        const text =
          data.message ??
          (type === "telegraph.purchase"
            ? `Telegraph ${data.intentId}: ${data.status} ($${data.billedUsd ?? "0"})`
            : type === "evidence.attached"
              ? `Attached ${data.verificationStatus} evidence for ${data.metricName} (${data.dataSource})`
              : type === "job.gap_recorded"
                ? `Gap recorded in ${data.section}: ${data.reason}`
                : type);

        setSseLog((prev) => {
          if (prev.some((p) => p.id === data.eventId)) return prev;
          return [...prev.slice(-30), { id: data.eventId ?? crypto.randomUUID(), type, text, time: data.timestamp ?? new Date().toISOString() }];
        });

        // Refresh queries when state changes or finishes
        void queryClient.invalidateQueries({ queryKey: ["job", jobId] });
        if (type === "job.state_changed" && ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(data.toStatus)) {
          void queryClient.invalidateQueries({ queryKey: ["income", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["evidence", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["wash", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["supply", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["report", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["telegraph-activity"] });
          es.close();
          setSseConnected(false);
        }
      } catch {
        // ignore malformed heartbeat
      }
    };

    for (const evType of [
      "job.state_changed",
      "task.updated",
      "spend.checked",
      "telegraph.purchase",
      "evidence.attached",
      "job.gap_recorded",
    ]) {
      es.addEventListener(evType, handleEvent(evType));
    }

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [jobId, queryClient]);

  const incomeQuery = useQuery({
    queryKey: ["income", jobId],
    queryFn: () => apiClient.getIncomeStatement(jobId),
    enabled: isTerminal || Boolean(job && job.progressPercent >= 88),
  });

  const evidenceQuery = useQuery({
    queryKey: ["evidence", jobId],
    queryFn: () => apiClient.getJobEvidence(jobId),
    refetchInterval: isTerminal ? false : 3000,
  });

  const washQuery = useQuery({
    queryKey: ["wash", jobId],
    queryFn: () => apiClient.getWashActivity(jobId),
    enabled: isTerminal,
  });

  const supplyQuery = useQuery({
    queryKey: ["supply", jobId],
    queryFn: () => apiClient.getTokenSupply(jobId),
    enabled: isTerminal,
  });

  const reportQuery = useQuery({
    queryKey: ["report", jobId],
    queryFn: () => apiClient.getReport(jobId),
    enabled: isTerminal,
  });

  const telegraphActQuery = useQuery({
    queryKey: ["telegraph-activity"],
    queryFn: () => apiClient.getTelegraphActivity(),
    refetchInterval: isTerminal ? false : 3000,
  });

  if (jobQuery.isLoading || !job) {
    return (
      <div className="dreelio-card" style={{ padding: 36, textAlign: "center", color: "#757170" }}>
        Loading research workspace...
      </div>
    );
  }

  const jobTelegraphRows = (telegraphActQuery.data?.activity ?? []).filter((r) => r.jobId === job.id);
  const currentStageIdx = PIPELINE_STAGES.indexOf(
    (job.status === "COMPLETED_WITH_GAPS" || job.status === "FAILED" ? "COMPLETED" : job.status) as (typeof PIPELINE_STAGES)[number],
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      {/* Workspace Header & Live SSE State Machine */}
      <div className="dreelio-card" style={{ padding: 24 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 16,
            marginBottom: 18,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
              <span className="font-mono-eyebrow">PROTOCOL RESEARCH WORKSPACE</span>
              <span className="font-mono-data" style={{ fontSize: 11, color: "#757170" }}>
                Job #{job.id.slice(0, 8)}
              </span>
              {sseConnected && (
                <span
                  className="font-mono-data"
                  style={{
                    fontSize: 10.5,
                    color: "#0ea158",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Radio size={12} /> SSE LIVE
                </span>
              )}
            </div>
            <h2 style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: "-0.03em" }}>
              {job.protocol.name}{" "}
              <span style={{ color: "#757170", fontWeight: 500 }}>({job.protocol.tokenSymbol})</span>
            </h2>
            <div className="font-mono-data" style={{ fontSize: 12, color: "#757170", marginTop: 4 }}>
              Contract: {job.protocol.tokenAddress}
              {job.pinnedMainnetBlock ? `  |  Pinned Mainnet Block: #${job.pinnedMainnetBlock}` : ""}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
            <JobStatusBadge status={job.status} />
            <div className="font-mono-data" style={{ fontSize: 11.5, color: "#453f3d" }}>
              Sepolia Spend: <strong>${Number(job.totalSpentUsd).toFixed(4)}</strong> / cap $
              {Number(job.budgetCapUsd).toFixed(2)} ({job.telegraphCallsUsed}/{job.maxTelegraphCalls} calls)
            </div>
          </div>
        </div>

        {/* Visual State Machine Progress Bar */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
            gap: 8,
            marginBottom: 16,
          }}
        >
          {PIPELINE_STAGES.map((stage, idx) => {
            const done = idx < currentStageIdx || isTerminal;
            const active = idx === currentStageIdx && !isTerminal;
            const label =
              stage === "COMPLETED" && job.status === "COMPLETED_WITH_GAPS"
                ? "COMPLETED W/ GAPS"
                : stage === "COMPLETED" && job.status === "FAILED"
                  ? "FAILED"
                  : stage.replace(/_/g, " ");
            return (
              <div
                key={stage}
                className="font-mono-data"
                style={{
                  padding: "8px 10px",
                  borderRadius: 12,
                  fontSize: 10.5,
                  fontWeight: 600,
                  border: active
                    ? "1px solid #156cc2"
                    : done
                      ? "1px solid rgba(14,161,88,0.35)"
                      : "1px solid #e4e2e2",
                  background: active
                    ? "rgba(21,108,194,0.08)"
                    : done
                      ? "rgba(14,161,88,0.08)"
                      : "#f9f8f8",
                  color: active ? "#156cc2" : done ? "#0ea158" : "#757170",
                  textAlign: "center",
                }}
              >
                {label}
              </div>
            );
          })}
        </div>

        {/* Sub-Task Execution Feed & Live SSE Stream */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
          <div className="dreelio-inner" style={{ padding: 14 }}>
            <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
              AUTONOMOUS SUB-TASK PLAN ({job.tasks.length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 190, overflowY: "auto" }}>
              {job.tasks.map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    fontSize: 12.5,
                    paddingBottom: 6,
                    borderBottom: "1px solid #efeae6",
                  }}
                >
                  {t.status === "SUCCEEDED" ? (
                    <CheckCircle2 size={15} color="#0ea158" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : t.status === "FAILED" ? (
                    <XCircle size={15} color="#c9502e" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : t.status === "SKIPPED" || t.status === "PARTIAL" ? (
                    <AlertTriangle size={15} color="#cf8d13" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <Clock size={15} color="#156cc2" style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: "#1a1615" }}>{t.label}</div>
                    {t.message && <div style={{ fontSize: 11.5, color: "#757170", marginTop: 2 }}>{t.message}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="dreelio-inner" style={{ padding: 14 }}>
            <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
              LIVE TELEMETRY FEED (SSE + POLLING FALLBACK)
            </div>
            <div
              className="font-mono-data"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 5,
                fontSize: 11,
                maxHeight: 190,
                overflowY: "auto",
                color: "#453f3d",
              }}
            >
              {sseLog.length === 0 ? (
                <div style={{ color: "#757170" }}>{job.currentStageMessage}</div>
              ) : (
                sseLog.map((entry) => (
                  <div key={entry.id}>
                    <span style={{ color: "#757170" }}>{entry.time.slice(11, 19)} </span>
                    <span style={{ color: "#156cc2", fontWeight: 600 }}>[{entry.type}] </span>
                    <span>{entry.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Graceful Degradation Gap Banner */}
        {job.gaps.length > 0 && (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 16,
              background: "rgba(207, 141, 19, 0.09)",
              border: "1px solid rgba(207, 141, 19, 0.3)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 13, color: "#1a1615", marginBottom: 6 }}>
              <AlertTriangle size={16} color="#cf8d13" />
              Graceful Degradation — {job.gaps.length} Disclosed Intelligence Gap(s)
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#453f3d", lineHeight: 1.55 }}>
              {job.gaps.map((g, i) => (
                <li key={i}>
                  <strong>{g.section}</strong>
                  {g.intentId ? ` (${g.intentId})` : ""}: {g.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Dreelio Segmented Workspace Tab Bar */}
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          background: "#f4f1ee",
          padding: 6,
          borderRadius: 9999,
          border: "1px solid #e4e2e2",
          width: "fit-content",
        }}
      >
        {(
          [
            { key: "income", label: "Token Income Statement", icon: Activity },
            { key: "evidence", label: `Evidence Centre (${evidenceQuery.data?.count ?? 0})`, icon: FileSearch },
            { key: "wash", label: "Wash Activity", icon: ShieldAlert },
            { key: "supply", label: "Token Supply", icon: Coins },
            { key: "telegraph", label: `Telegraph Receipts (${jobTelegraphRows.length})`, icon: Receipt },
            { key: "report", label: "Report & PDF", icon: FileText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                border: "none",
                borderRadius: 9999,
                padding: "9px 16px",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                background: active ? "#1a1615" : "transparent",
                color: active ? "#ffffff" : "#453f3d",
                transition: "background 140ms ease",
              }}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TOKEN INCOME STATEMENT */}
      {activeTab === "income" && (
        <IncomeStatementView
          statement={incomeQuery.data ?? { ready: false, status: job.status }}
          evidence={evidenceQuery.data?.evidence ?? []}
          onInspectEvidence={setInspectedEvidence}
        />
      )}

      {/* TAB 2: EVIDENCE CENTRE LEDGER */}
      {activeTab === "evidence" && (
        <div className="dreelio-card" style={{ overflow: "hidden" }}>
          <div style={{ padding: "18px 22px", borderBottom: "1px solid #e4e2e2" }}>
            <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
              FULL AUDITABLE EVIDENCE LEDGER
            </div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              Every Observation Traced to Source, Operator Host &amp; Receipt
            </h3>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="dreelio-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th style={{ textAlign: "right" }}>Observed Value</th>
                  <th>Source</th>
                  <th>Operator Host</th>
                  <th>Status</th>
                  <th>Indep. Ops</th>
                  <th style={{ textAlign: "right" }}>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {(evidenceQuery.data?.evidence ?? []).map((ev) => (
                  <tr key={ev.id}>
                    <td style={{ fontWeight: 600 }}>{ev.metricName}</td>
                    <td className="tabular-nums font-mono-data" style={{ textAlign: "right" }}>
                      {ev.observedValue ? formatFinancialValue(ev.observedValue, ev.unit) : ev.observedText ?? "UNAVAILABLE"}
                    </td>
                    <td className="font-mono-data" style={{ fontSize: 12 }}>
                      {ev.dataSource}
                    </td>
                    <td className="font-mono-data" style={{ fontSize: 12, color: "#757170" }}>
                      {ev.operatorHost ?? "n/a"}
                    </td>
                    <td>
                      <VerificationBadge status={ev.verificationStatus} />
                    </td>
                    <td className="tabular-nums font-mono-data">{ev.independentCorroborationCount}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="btn-pill-dark"
                        style={{ padding: "5px 12px", fontSize: 12 }}
                        onClick={() => setInspectedEvidence(ev)}
                      >
                        Drawer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WASH ACTIVITY ANALYSIS */}
      {activeTab === "wash" && (
        <div className="dreelio-card" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 18 }}>
          {!washQuery.data?.ready || !washQuery.data.washActivity ? (
            <div style={{ color: "#757170" }}>Wash activity analysis is computing...</div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                <div>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                    ACTIVITY INTEGRITY &amp; WASH RISK SIGNALS
                  </div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>
                    {washQuery.data.washActivity.subject}
                  </h3>
                </div>
                <VerificationBadge status={washQuery.data.washActivity.verificationStatus} />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">TELEGRAPH VERDICT</div>
                  <div className="font-mono-data" style={{ fontSize: 20, fontWeight: 600, marginTop: 6 }}>
                    {washQuery.data.washActivity.verdict}
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">RISK INDICATOR LEVEL</div>
                  <div className="font-mono-data" style={{ fontSize: 20, fontWeight: 600, marginTop: 6 }}>
                    {washQuery.data.washActivity.riskIndicatorLevel}
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">POTENTIAL WASH SHARE</div>
                  <div className="tabular-nums font-mono-data" style={{ fontSize: 20, fontWeight: 600, marginTop: 6 }}>
                    {washQuery.data.washActivity.washVolumePct
                      ? `${Number(washQuery.data.washActivity.washVolumePct).toFixed(2)}%`
                      : "UNAVAILABLE"}
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">24H VOL / MCAP RATIO</div>
                  <div className="tabular-nums font-mono-data" style={{ fontSize: 20, fontWeight: 600, marginTop: 6 }}>
                    {washQuery.data.washActivity.supportingCrossChecks.volumeToMarketCap24hPct
                      ? `${Number(washQuery.data.washActivity.supportingCrossChecks.volumeToMarketCap24hPct).toFixed(2)}%`
                      : "UNAVAILABLE"}
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 14.5, color: "#453f3d", lineHeight: 1.6 }}>
                {washQuery.data.washActivity.summary}
              </p>

              {washQuery.data.washActivity.signals.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="font-mono-eyebrow">OBSERVED SIGNALS</div>
                  {washQuery.data.washActivity.signals.map((s, idx) => (
                    <div key={idx} className="dreelio-inner" style={{ padding: 12, fontSize: 13 }}>
                      <span className="font-mono-data" style={{ fontWeight: 600, color: "#c9502e", marginRight: 8 }}>
                        [{s.severity}]
                      </span>
                      {s.description}
                      <span style={{ color: "#757170", marginLeft: 8 }}>({s.source})</span>
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  background: "#f4f1ee",
                  border: "1px solid #e4e2e2",
                  borderRadius: 14,
                  padding: 14,
                  fontSize: 12.5,
                  color: "#453f3d",
                }}
              >
                <strong>Non-Accusatory Methodology Notice: </strong>
                {washQuery.data.washActivity.disclaimer}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: TOKEN SUPPLY ANALYSIS */}
      {activeTab === "supply" && (
        <div className="dreelio-card" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 18 }}>
          {!supplyQuery.data?.ready || !supplyQuery.data.reconciliation ? (
            <div style={{ color: "#757170" }}>Reconciling multi-source token supply...</div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                <div>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                    AUTHORITATIVE ON-CHAIN SUPPLY RECONCILIATION
                  </div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>
                    Ethereum Mainnet viem vs. Telegraph &amp; CoinGecko
                  </h3>
                </div>
                <VerificationBadge status={supplyQuery.data.reconciliation.verificationStatus} />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">AUTHORITATIVE TOTAL SUPPLY</div>
                  <div className="tabular-nums font-mono-data" style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
                    {formatFinancialValue(supplyQuery.data.reconciliation.authoritativeTotalSupply, "TOKENS")}
                  </div>
                  <div style={{ fontSize: 11.5, color: "#0ea158", marginTop: 4 }}>
                    Source: {supplyQuery.data.reconciliation.authoritativeSource}
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">CIRCULATING SUPPLY (REPORTED)</div>
                  <div className="tabular-nums font-mono-data" style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
                    {formatFinancialValue(supplyQuery.data.reconciliation.circulatingSupply, "TOKENS")}
                  </div>
                  <div style={{ fontSize: 11.5, color: "#757170", marginTop: 4 }}>
                    {supplyQuery.data.reconciliation.circulatingSupplyRatioPct
                      ? `${Number(supplyQuery.data.reconciliation.circulatingSupplyRatioPct).toFixed(2)}% of total supply`
                      : "Unavailable"}
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow">CONTRACT ARCHITECTURE</div>
                  <div className="font-mono-data" style={{ fontSize: 16, fontWeight: 600, marginTop: 6 }}>
                    {supplyQuery.data.reconciliation.isProxy
                      ? `Proxy (${supplyQuery.data.reconciliation.proxyStandard})`
                      : "Standard Non-Proxy ERC-20"}
                  </div>
                  <div className="font-mono-data" style={{ fontSize: 11.5, color: "#757170", marginTop: 4 }}>
                    Decimals: {supplyQuery.data.reconciliation.decimals ?? "n/a"} | Block #
                    {supplyQuery.data.pinnedMainnetBlock ?? "latest"}
                  </div>
                </div>
              </div>

              {supplyQuery.data.reconciliation.discrepancies.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="font-mono-eyebrow">CROSS-SOURCE RECONCILIATION &amp; CONTRADICTIONS</div>
                  {supplyQuery.data.reconciliation.discrepancies.map((d, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: 14,
                        borderRadius: 14,
                        border:
                          d.severity === "CONTRADICTION"
                            ? "1px solid rgba(201, 80, 46, 0.35)"
                            : "1px solid #e4e2e2",
                        background:
                          d.severity === "CONTRADICTION" ? "rgba(201, 80, 46, 0.06)" : "#f9f8f8",
                        fontSize: 13.5,
                      }}
                    >
                      <strong
                        className="font-mono-data"
                        style={{
                          color: d.severity === "CONTRADICTION" ? "#c9502e" : "#0ea158",
                          marginRight: 8,
                        }}
                      >
                        [{d.severity} • Δ {Number(d.deviationPct).toFixed(2)}%]
                      </strong>
                      {d.explanation}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 5: TELEGRAPH ACTIVITY & RECEIPTS LOG */}
      {activeTab === "telegraph" && (
        <div className="dreelio-card" style={{ overflow: "hidden" }}>
          <div style={{ padding: "18px 22px", borderBottom: "1px solid #e4e2e2" }}>
            <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
              SETTLEMENT LAYER: ETHEREUM SEPOLIA (eip155:11155111)
            </div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              Real Telegraph Requests, Quoted Costs &amp; Cryptographic Receipts
            </h3>
          </div>
          {jobTelegraphRows.length === 0 ? (
            <div style={{ padding: 32, textAlign: "center", color: "#757170", fontSize: 14 }}>
              No Telegraph requests recorded for this job yet.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="dreelio-table">
                <thead>
                  <tr>
                    <th>Canonical Intent</th>
                    <th>Status</th>
                    <th>HTTP</th>
                    <th style={{ textAlign: "right" }}>Quoted / Billed USD</th>
                    <th>Miner / Operator</th>
                    <th>Receipt Hash / Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {jobTelegraphRows.map((row) => (
                    <tr key={row.id}>
                      <td className="font-mono-data" style={{ fontSize: 12, fontWeight: 600 }}>
                        {row.intentId}
                        <div style={{ fontSize: 10.5, color: "#757170", fontWeight: 400 }}>
                          Idem: {row.idempotencyKey.slice(0, 14)}…
                        </div>
                      </td>
                      <td>
                        <VerificationBadge
                          status={
                            row.status === "SUCCEEDED"
                              ? "VERIFIED"
                              : row.status === "DRY_RUN"
                                ? "REPORTED"
                                : row.status === "PARTIAL"
                                  ? "ESTIMATED"
                                  : "UNAVAILABLE"
                          }
                        />
                      </td>
                      <td className="font-mono-data">{row.httpStatus}</td>
                      <td className="tabular-nums font-mono-data" style={{ textAlign: "right" }}>
                        ${Number(row.quotedUsd).toFixed(4)} / <strong>${Number(row.billedUsd).toFixed(4)}</strong>
                      </td>
                      <td className="font-mono-data" style={{ fontSize: 12 }}>
                        {row.providerSlug ?? "unassigned"}
                        <div style={{ fontSize: 10.5, color: "#757170" }}>{row.operatorHost ?? "n/a"}</div>
                      </td>
                      <td className="font-mono-data" style={{ fontSize: 11.5, color: "#453f3d" }}>
                        {row.receiptHash ?? row.errorMessage ?? "No receipt (not charged)"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: RESEARCH REPORT & PDF EXPORT */}
      {activeTab === "report" && (
        <div className="dreelio-card" style={{ padding: 26, display: "flex", flexDirection: "column", gap: 18 }}>
          {!reportQuery.data?.ready || !reportQuery.data.report ? (
            <div style={{ color: "#757170" }}>Research report will be ready once job calculations complete...</div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
                <div>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                    INSTITUTIONAL RESEARCH REPORT
                  </div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>
                    {reportQuery.data.report.title}
                  </h3>
                </div>
                <a
                  href={apiClient.getReportPdfUrl(job.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-pill-dark"
                  style={{ textDecoration: "none" }}
                >
                  <Download size={15} /> Export Report PDF
                </a>
              </div>

              <div className="dreelio-bento" style={{ padding: 18 }}>
                <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                  EXECUTIVE SUMMARY
                </div>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.65, color: "#1a1615" }}>
                  {reportQuery.data.report.executiveSummary}
                </p>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                    REVENUE BREAKDOWN
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.7, color: "#453f3d" }}>
                    <div>Gross Fees (30D): <strong>{reportQuery.data.report.revenueBreakdown.grossFees30d}</strong></div>
                    <div>Net Revenue (30D): <strong>{reportQuery.data.report.revenueBreakdown.netRevenue30d}</strong></div>
                    <div>Take Rate: <strong>{reportQuery.data.report.revenueBreakdown.takeRatePct}</strong></div>
                    <div>30D Growth: <strong>{reportQuery.data.report.revenueBreakdown.growth30dPct}</strong></div>
                  </div>
                </div>
                <div className="dreelio-inner" style={{ padding: 16 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                    CONCLUSION
                  </div>
                  <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "#453f3d" }}>
                    {reportQuery.data.report.conclusion}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Slide-Over Evidence Centre Inspector Drawer */}
      <EvidenceDrawer record={inspectedEvidence} onClose={() => setInspectedEvidence(null)} />
    </div>
  );
}
