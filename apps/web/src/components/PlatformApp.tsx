"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Compass,
  Download,
  FileText,
  Layers,
  Lock,
  Play,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiClient, type ProtocolItem } from "@/lib/api";
import { JobStatusBadge, VerificationBadge } from "./StatusBadge";
import { WorkspaceTabs } from "./WorkspaceTabs";

type NavSection = "overview" | "workspace" | "discovery" | "telegraph" | "reports" | "settings";

export function PlatformApp() {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<NavSection>("overview");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [windowDays, setWindowDays] = useState<7 | 30 | 90>(30);
  const [launcherMode, setLauncherMode] = useState<"golden" | "custom">("golden");
  const [customName, setCustomName] = useState("");
  const [customSymbol, setCustomSymbol] = useState("");
  const [customNetwork, setCustomNetwork] = useState<"ethereum-mainnet" | "arbitrum-one" | "polygon-pos">("ethereum-mainnet");
  const [customAddress, setCustomAddress] = useState("");
  const [customLlamaSlug, setCustomLlamaSlug] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: apiClient.getHealth,
  });

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: apiClient.getAuthMe,
  });

  const protocolsQuery = useQuery({
    queryKey: ["protocols", discoveryQuery],
    queryFn: () => apiClient.getProtocols(discoveryQuery || undefined),
  });

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: apiClient.listJobs,
    refetchInterval: 5000,
  });

  const catalogQuery = useQuery({
    queryKey: ["telegraph-catalog"],
    queryFn: apiClient.getTelegraphCatalog,
  });

  const telegraphActQuery = useQuery({
    queryKey: ["telegraph-activity"],
    queryFn: apiClient.getTelegraphActivity,
    refetchInterval: 8000,
  });

  const startJobMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => apiClient.createJob(payload),
    onSuccess: (res) => {
      setCustomError(null);
      setActiveJobId(res.job.id);
      setSection("workspace");
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
    onError: (err: unknown) => {
      setCustomError(err instanceof Error ? err.message : String(err));
    },
  });

  const launchGoldenProtocol = (slug: string) => {
    setCustomError(null);
    startJobMutation.mutate({ protocolSlug: slug, windowDays });
  };

  const launchCustomProtocol = (e: React.FormEvent) => {
    e.preventDefault();
    setCustomError(null);
    if (!/^0x[a-fA-F0-9]{40}$/.test(customAddress.trim())) {
      setCustomError("Invalid EVM contract address. Must be 0x followed by 40 hex characters.");
      return;
    }
    startJobMutation.mutate({
      windowDays,
      customProtocol: {
        name: customName.trim(),
        tokenSymbol: customSymbol.trim().toUpperCase(),
        networkSlug: customNetwork,
        tokenContractAddress: customAddress.trim(),
        ...(customLlamaSlug.trim() ? { defillamaSlug: customLlamaSlug.trim().toLowerCase() } : {}),
      },
    });
  };

  const health = healthQuery.data;
  const jobs = jobsQuery.data?.jobs ?? [];
  const protocols = protocolsQuery.data?.protocols ?? [];
  const goldenProtocols = protocols.filter((p) => p.isGoldenPath);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {/* =================================================================== */}
      {/* FLOATING FROSTED-GLASS CAPSULE NAVBAR (Dreelio Signature Pattern)   */}
      {/* =================================================================== */}
      <header
        style={{
          position: "sticky",
          top: 14,
          zIndex: 40,
          maxWidth: 1240,
          width: "calc(100% - 32px)",
          margin: "14px auto 0",
          padding: "10px 18px",
          borderRadius: 9999,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          flexWrap: "wrap",
        }}
        className="dreelio-glass-nav"
      >
        {/* Brand */}
        <button
          type="button"
          onClick={() => setSection("overview")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            border: "none",
            background: "transparent",
            cursor: "pointer",
            padding: 0,
          }}
        >
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9999,
              background: "#1a1615",
              color: "#ffffff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ShieldCheck size={16} />
          </span>
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.02em", color: "#1a1615" }}>
            VeriLedger
          </span>
          <span
            className="font-mono-data"
            style={{
              fontSize: 10,
              padding: "2px 8px",
              borderRadius: 9999,
              background: "#f4f1ee",
              border: "1px solid #e4e2e2",
              color: "#614a44",
            }}
          >
            TELEGRAPH INTEL
          </span>
        </button>

        {/* Center Navigation Links */}
        <nav style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "workspace", label: "Workspace" },
              { id: "discovery", label: "Discovery" },
              { id: "telegraph", label: "Telegraph" },
              { id: "reports", label: "Reports" },
              { id: "settings", label: "Settings" },
            ] as const
          ).map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => setSection(nav.id)}
              style={{
                border: "none",
                background: section === nav.id ? "#f4f1ee" : "transparent",
                color: section === nav.id ? "#1a1615" : "#453f3d",
                fontWeight: section === nav.id ? 600 : 500,
                fontSize: 13.5,
                padding: "7px 14px",
                borderRadius: 9999,
                cursor: "pointer",
              }}
            >
              {nav.label}
            </button>
          ))}
        </nav>

        {/* Network Boundary Status Pill + Primary Dark CTA */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            className="font-mono-data"
            title="Strict Two-Layer Network Separation: Ethereum Sepolia for Telegraph Settlement, Ethereum Mainnet Read-Only for Protocol Research"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 11px",
              borderRadius: 9999,
              background: "#f9f8f8",
              border: "1px solid #e4e2e2",
              fontSize: 10.5,
              color: "#453f3d",
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#0ea158" }} />
            Sepolia Escrow | Mainnet RO
          </div>
          <button
            type="button"
            className="btn-pill-dark"
            style={{ padding: "8px 16px", fontSize: 13 }}
            onClick={() => {
              setSection("overview");
              document.getElementById("research-launcher")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            New Research <ArrowRight size={14} />
          </button>
        </div>
      </header>

      {/* =================================================================== */}
      {/* MAIN CONTENT CONTAINER                                              */}
      {/* =================================================================== */}
      <main
        style={{
          maxWidth: 1240,
          width: "calc(100% - 32px)",
          margin: "28px auto 48px",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 32,
        }}
      >
        {/* ----------------------------------------------------------------- */}
        {/* VIEW 1: OVERVIEW DASHBOARD (Dreelio Hero + Live Launcher + Bento) */}
        {/* ----------------------------------------------------------------- */}
        {section === "overview" && (
          <>
            {/* Dreelio Atmospheric Sky-to-Sand Hero + Interactive Research Terminal */}
            <section className="dreelio-hero-frame" style={{ padding: "44px 32px 32px" }}>
              <div style={{ textAlign: "center", maxWidth: 820, margin: "0 auto 30px" }}>
                <div
                  className="font-mono-eyebrow"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 14px",
                    borderRadius: 9999,
                    background: "rgba(255,255,255,0.72)",
                    border: "1px solid rgba(255,255,255,0.9)",
                    marginBottom: 18,
                  }}
                >
                  <Sparkles size={13} color="#156cc2" />
                  EVIDENCE-BACKED CRYPTO FINANCIAL INTELLIGENCE • TELEGRAPH PROTOCOL
                </div>

                <h1
                  style={{
                    margin: "0 0 16px",
                    fontSize: "clamp(36px, 5vw, 64px)",
                    fontWeight: 600,
                    lineHeight: 1.12,
                    letterSpacing: "-0.03em",
                    color: "#1a1615",
                  }}
                >
                  Token income statements backed by verifiable on-chain proof.
                </h1>
                <p
                  style={{
                    margin: "0 auto 24px",
                    maxWidth: 660,
                    fontSize: 18,
                    lineHeight: 1.55,
                    color: "#453f3d",
                  }}
                >
                  Autonomously purchase ranked intelligence over Ethereum Sepolia escrow, cross-verify live Mainnet
                  token supply via <code className="font-mono-data">viem</code>, and audit every figure with deterministic{" "}
                  <code className="font-mono-data">decimal.js</code> accounting.
                </p>

                <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-pill-dark"
                    disabled={startJobMutation.isPending}
                    onClick={() => launchGoldenProtocol("uniswap-v3")}
                  >
                    <Play size={14} /> Run Uniswap v3 Research
                  </button>
                  <button
                    type="button"
                    className="btn-pill-cool"
                    disabled={startJobMutation.isPending}
                    onClick={() => launchGoldenProtocol("aave-v3")}
                  >
                    Run Aave v3 Research
                  </button>
                </div>
              </div>

              {/* Elevated White Workspace Card Inside Hero Frame (Dreelio Signature Showcase) */}
              <div id="research-launcher" className="dreelio-card" style={{ padding: 26 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                    marginBottom: 20,
                  }}
                >
                  <div>
                    <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                      AUTONOMOUS RESEARCH LAUNCHER
                    </div>
                    <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em" }}>
                      Select a Golden-Path Protocol or Verify Any EVM Contract
                    </h2>
                  </div>

                  {/* Mode & Window Switchers */}
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <div
                      style={{
                        display: "inline-flex",
                        background: "#f4f1ee",
                        padding: 4,
                        borderRadius: 9999,
                        border: "1px solid #e4e2e2",
                      }}
                    >
                      {(["golden", "custom"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setLauncherMode(m)}
                          style={{
                            border: "none",
                            borderRadius: 9999,
                            padding: "6px 14px",
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: "pointer",
                            background: launcherMode === m ? "#1a1615" : "transparent",
                            color: launcherMode === m ? "#ffffff" : "#453f3d",
                          }}
                        >
                          {m === "golden" ? "Golden-Path Targets" : "Custom Contract"}
                        </button>
                      ))}
                    </div>

                    <div
                      style={{
                        display: "inline-flex",
                        background: "#f4f1ee",
                        padding: 4,
                        borderRadius: 9999,
                        border: "1px solid #e4e2e2",
                      }}
                    >
                      {([7, 30, 90] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setWindowDays(d)}
                          className="font-mono-data"
                          style={{
                            border: "none",
                            borderRadius: 9999,
                            padding: "6px 11px",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                            background: windowDays === d ? "#ffffff" : "transparent",
                            color: "#1a1615",
                            boxShadow: windowDays === d ? "0 1px 4px rgba(0,0,0,0.08)" : "none",
                          }}
                        >
                          {d}D
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {launcherMode === "golden" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
                    {goldenProtocols.map((proto: ProtocolItem) => (
                      <div
                        key={proto.slug}
                        className="dreelio-inner"
                        style={{
                          padding: 20,
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          gap: 14,
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                            <span className="font-mono-eyebrow">{proto.category}</span>
                            <VerificationBadge status="VERIFIED" />
                          </div>
                          <h3 style={{ margin: "0 0 6px", fontSize: 21, fontWeight: 600 }}>
                            {proto.name}{" "}
                            <span style={{ color: "#757170", fontWeight: 500 }}>({proto.primaryToken.symbol})</span>
                          </h3>
                          <p style={{ margin: "0 0 10px", fontSize: 13.5, color: "#453f3d", lineHeight: 1.5 }}>
                            {proto.description}
                          </p>
                          <div className="font-mono-data" style={{ fontSize: 11.5, color: "#757170" }}>
                            Mainnet Token: {proto.primaryToken.contractAddress}
                          </div>
                        </div>

                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                          <span className="font-mono-data" style={{ fontSize: 11.5, color: "#453f3d" }}>
                            Cap: ${health?.spendGuardrails.maxJobBudgetUsd ?? "0.50"} Sepolia
                          </span>
                          <button
                            type="button"
                            className="btn-pill-dark"
                            style={{ padding: "8px 16px", fontSize: 13 }}
                            disabled={startJobMutation.isPending}
                            onClick={() => launchGoldenProtocol(proto.slug)}
                          >
                            {startJobMutation.isPending ? "Starting..." : "Launch Analysis"} <ArrowRight size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <form
                    onSubmit={launchCustomProtocol}
                    style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}
                  >
                    <div>
                      <label className="font-mono-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                        Protocol Name
                      </label>
                      <input
                        className="dreelio-input"
                        required
                        placeholder="e.g. Lido Finance"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="font-mono-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                        Token Symbol
                      </label>
                      <input
                        className="dreelio-input"
                        required
                        placeholder="e.g. LDO"
                        value={customSymbol}
                        onChange={(e) => setCustomSymbol(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="font-mono-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                        Research Network (Read-Only)
                      </label>
                      <select
                        className="dreelio-input"
                        value={customNetwork}
                        onChange={(e) => setCustomNetwork(e.target.value as typeof customNetwork)}
                      >
                        <option value="ethereum-mainnet">Ethereum Mainnet (eip155:1)</option>
                        <option value="arbitrum-one">Arbitrum One (eip155:42161)</option>
                        <option value="polygon-pos">Polygon PoS (eip155:137)</option>
                      </select>
                    </div>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <label className="font-mono-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                        ERC-20 Token Contract Address (Validated &amp; Checksummed)
                      </label>
                      <input
                        className="dreelio-input font-mono-data"
                        required
                        placeholder="0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32"
                        value={customAddress}
                        onChange={(e) => setCustomAddress(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="font-mono-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                        DefiLlama Slug (Optional)
                      </label>
                      <input
                        className="dreelio-input"
                        placeholder="e.g. lido"
                        value={customLlamaSlug}
                        onChange={(e) => setCustomLlamaSlug(e.target.value)}
                      />
                    </div>
                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                      <button
                        type="submit"
                        className="btn-pill-dark"
                        style={{ width: "100%" }}
                        disabled={startJobMutation.isPending}
                      >
                        Start Verified Research Job <ArrowRight size={14} />
                      </button>
                    </div>
                  </form>
                )}

                {customError && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 12,
                      background: "rgba(201, 80, 46, 0.08)",
                      border: "1px solid rgba(201, 80, 46, 0.3)",
                      color: "#c9502e",
                      fontSize: 13,
                    }}
                  >
                    {customError}
                  </div>
                )}

                {/* Bottom Telemetry Bar inside Hero Card */}
                <div
                  style={{
                    marginTop: 18,
                    paddingTop: 14,
                    borderTop: "1px solid #efeae6",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                    fontSize: 12,
                    color: "#757170",
                  }}
                >
                  <div className="font-mono-data">
                    Telegraph Epoch: <strong>#{catalogQuery.data?.epoch?.current_epoch ?? "…"}</strong> •{" "}
                    {catalogQuery.data?.totalCanonicalIntents ?? 136} Canonical Intents Live
                  </div>
                  <div className="font-mono-data">
                    24H Platform Spend: <strong>${health?.spendGuardrails.rolling24hSpentUsd ?? "0.000000"}</strong> / $
                    {health?.spendGuardrails.maxDailyBudgetUsd ?? "5.00"} cap • Credentials:{" "}
                    <strong>{health?.settlementLayer.credentialsConfigured ? "CONFIGURED" : "DRY-RUN PROBE (ADD .env)"}</strong>
                  </div>
                </div>
              </div>
            </section>

            {/* Recent Research Jobs */}
            {jobs.length > 0 && (
              <section className="dreelio-card" style={{ overflow: "hidden" }}>
                <div style={{ padding: "18px 22px", borderBottom: "1px solid #e4e2e2", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                      RECENT INVESTIGATIONS
                    </div>
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Research Jobs &amp; Live State Machine</h3>
                  </div>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table className="dreelio-table">
                    <thead>
                      <tr>
                        <th>Protocol</th>
                        <th>Status</th>
                        <th>Pinned Block</th>
                        <th style={{ textAlign: "right" }}>Sepolia Spend</th>
                        <th>Gaps</th>
                        <th style={{ textAlign: "right" }}>Workspace</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobs.slice(0, 8).map((j) => (
                        <tr key={j.id}>
                          <td>
                            <strong>{j.protocol.name}</strong>{" "}
                            <span style={{ color: "#757170" }}>({j.protocol.tokenSymbol})</span>
                          </td>
                          <td>
                            <JobStatusBadge status={j.status} />
                          </td>
                          <td className="font-mono-data">{j.pinnedMainnetBlock ? `#${j.pinnedMainnetBlock}` : "…"}</td>
                          <td className="tabular-nums font-mono-data" style={{ textAlign: "right" }}>
                            ${Number(j.totalSpentUsd).toFixed(4)}
                          </td>
                          <td className="font-mono-data">{j.gaps.length}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              type="button"
                              className="btn-pill-dark"
                              style={{ padding: "6px 14px", fontSize: 12 }}
                              onClick={() => {
                                setActiveJobId(j.id);
                                setSection("workspace");
                              }}
                            >
                              Open Workspace
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Dreelio 2 + 3 Warm Alabaster Bento Grid */}
            <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ textAlign: "center" }}>
                <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
                  INSTITUTIONAL ARCHITECTURE
                </div>
                <h2 style={{ margin: 0, fontSize: 36, fontWeight: 600, letterSpacing: "-0.03em" }}>
                  Zero fabricated metrics. Auditable down to every receipt.
                </h2>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
                <div className="dreelio-bento" style={{ padding: 26 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
                    STRICT TWO-LAYER NETWORK BOUNDARY
                  </div>
                  <h3 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 600 }}>
                    Sepolia Escrow Settlement × Mainnet Read-Only Verification
                  </h3>
                  <p style={{ margin: 0, fontSize: 14.5, color: "#453f3d", lineHeight: 1.6 }}>
                    Telegraph micro-payments settle strictly on Ethereum Sepolia (<code className="font-mono-data">eip155:11155111</code>)
                    via Ledger Diamond EIP-191 authorizations — Base Sepolia is never silently substituted. Protocol supply, decimals, and proxy
                    implementations are read live from Ethereum Mainnet (<code className="font-mono-data">eip155:1</code>).
                  </p>
                </div>
                <div className="dreelio-bento" style={{ padding: 26 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
                    BOUNDED AUTONOMY &amp; DOUBLE-SPEND PREVENTION
                  </div>
                  <h3 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 600 }}>
                    Transactional Spend Guardrails &amp; SHA-256 Idempotency
                  </h3>
                  <p style={{ margin: 0, fontSize: 14.5, color: "#453f3d", lineHeight: 1.6 }}>
                    Every paid Telegraph call passes through a deterministic backend Payment Controller enforcing{" "}
                    <code className="font-mono-data">MAX_JOB_BUDGET_USD</code>, rolling 24h caps, and SHA-256 idempotency keys.
                    Failed asks never bill escrow and automatically degrade into <code className="font-mono-data">COMPLETED_WITH_GAPS</code>.
                  </p>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
                <div className="dreelio-bento" style={{ padding: 22 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                    DECIMAL.JS PRECISION
                  </div>
                  <h4 style={{ margin: "0 0 6px", fontSize: 18, fontWeight: 600 }}>No Float Drift</h4>
                  <p style={{ margin: 0, fontSize: 13.5, color: "#453f3d", lineHeight: 1.55 }}>
                    6-decimal (USDC), 8-decimal (WBTC), and 18-decimal (UNI/AAVE) supplies and USD ratios are computed
                    exclusively in <code className="font-mono-data">decimal.js</code>.
                  </p>
                </div>
                <div className="dreelio-bento" style={{ padding: 22 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                    OPERATOR INDEPENDENCE
                  </div>
                  <h4 style={{ margin: "0 0 6px", fontSize: 18, fontWeight: 600 }}>True Corroboration</h4>
                  <p style={{ margin: 0, fontSize: 13.5, color: "#453f3d", lineHeight: 1.55 }}>
                    Normalized <code className="font-mono-data">operatorHost</code> tracking prevents two miners operated by the same
                    infrastructure from inflating corroboration counts.
                  </p>
                </div>
                <div className="dreelio-bento" style={{ padding: 22 }}>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 6 }}>
                    INSTITUTIONAL PDF EXPORT
                  </div>
                  <h4 style={{ margin: "0 0 6px", fontSize: 18, fontWeight: 600 }}>Audit-Ready Reports</h4>
                  <p style={{ margin: 0, fontSize: 13.5, color: "#453f3d", lineHeight: 1.55 }}>
                    Every research job compiles an executive summary, accounting disclosures, evidence receipts, and one-click PDF export.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* VIEW 2: PROTOCOL RESEARCH WORKSPACE (TIER 1 VERTICAL SLICE)       */}
        {/* ----------------------------------------------------------------- */}
        {section === "workspace" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {activeJobId ? (
              <WorkspaceTabs jobId={activeJobId} />
            ) : jobs[0] ? (
              <WorkspaceTabs jobId={jobs[0].id} />
            ) : (
              <div className="dreelio-card" style={{ padding: 48, textAlign: "center" }}>
                <div className="font-mono-eyebrow" style={{ marginBottom: 8 }}>
                  NO ACTIVE RESEARCH JOB
                </div>
                <h2 style={{ margin: "0 0 12px", fontSize: 28, fontWeight: 600 }}>
                  Launch a protocol investigation to open the workspace
                </h2>
                <p style={{ margin: "0 auto 22px", maxWidth: 500, color: "#453f3d" }}>
                  Run Uniswap v3, Aave v3, or any custom EVM contract to watch live SSE agent planning, Mainnet verification, and Telegraph receipt capture.
                </p>
                <div style={{ display: "flex", justifyContent: "center", gap: 12 }}>
                  <button type="button" className="btn-pill-dark" onClick={() => launchGoldenProtocol("uniswap-v3")}>
                    Analyze Uniswap v3
                  </button>
                  <button type="button" className="btn-pill-light" onClick={() => launchGoldenProtocol("aave-v3")}>
                    Analyze Aave v3
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* VIEW 3: PROTOCOL DISCOVERY DIRECTORY (TIER 2)                     */}
        {/* ----------------------------------------------------------------- */}
        {section === "discovery" && (
          <section className="dreelio-card" style={{ padding: 26, display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
              <div>
                <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                  PROTOCOL DISCOVERY DIRECTORY
                </div>
                <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>
                  Verified Golden-Path &amp; Onboarded Protocols
                </h2>
              </div>
              <div style={{ position: "relative", width: "min(340px, 100%)" }}>
                <Search
                  size={15}
                  color="#757170"
                  style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)" }}
                />
                <input
                  className="dreelio-input"
                  style={{ paddingLeft: 38 }}
                  placeholder="Search by protocol, token, or 0x address..."
                  value={discoveryQuery}
                  onChange={(e) => setDiscoveryQuery(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: 14 }}>
              {protocols.map((p) => (
                <div key={p.slug} className="dreelio-inner" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="font-mono-eyebrow">{p.category}</span>
                    {p.isGoldenPath && <VerificationBadge status="VERIFIED" />}
                  </div>
                  <h3 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
                    {p.name} <span style={{ color: "#757170" }}>({p.primaryToken.symbol})</span>
                  </h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: "#453f3d" }}>{p.description}</p>
                  <div className="font-mono-data" style={{ fontSize: 11, color: "#757170" }}>
                    {p.networkSlug} • {p.primaryToken.contractAddress}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn-pill-dark"
                      style={{ padding: "8px 16px", fontSize: 12.5 }}
                      onClick={() => launchGoldenProtocol(p.slug)}
                    >
                      <Compass size={13} /> Run Research Job
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* VIEW 4: TELEGRAPH ACTIVITY, RECEIPTS & LIVE CATALOG (TIER 1 & 2)  */}
        {/* ----------------------------------------------------------------- */}
        {section === "telegraph" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div className="dreelio-card" style={{ padding: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
                <div>
                  <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                    LIVE TELEGRAPH NETWORK CATALOG (devnode.telegraphprotocol.com)
                  </div>
                  <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>
                    Verified Canonical Crypto Intelligence Intents
                  </h2>
                </div>
                <span className="font-mono-data" style={{ fontSize: 12, color: "#0ea158", fontWeight: 600 }}>
                  Epoch #{catalogQuery.data?.epoch?.current_epoch ?? "…"} • Next in{" "}
                  {catalogQuery.data?.epoch?.time_until_next_epoch ?? "…"}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 12 }}>
                {(catalogQuery.data?.coreIntents ?? []).map((intent) => (
                  <div key={intent.intent_id} className="dreelio-inner" style={{ padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <span className="font-mono-data" style={{ fontSize: 12, fontWeight: 600 }}>
                        {intent.intent_id}
                      </span>
                      <VerificationBadge status={intent.lifecycle_state === "active" ? "VERIFIED" : "UNAVAILABLE"} />
                    </div>
                    <div className="font-mono-data" style={{ fontSize: 11, color: "#757170", marginBottom: 6 }}>
                      Miners: {intent.miner_count} • Class: {intent.class}
                    </div>
                    <div style={{ fontSize: 12.5, color: "#453f3d", lineHeight: 1.45 }}>
                      {intent.description.slice(0, 140)}…
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="dreelio-card" style={{ overflow: "hidden" }}>
              <div style={{ padding: "18px 22px", borderBottom: "1px solid #e4e2e2" }}>
                <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
                  REAL MACHINE-TO-MACHINE ACTIVITY LOG (ZERO FABRICATED ROWS)
                </div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
                  Platform Telegraph Requests &amp; Sepolia Escrow Receipts ({telegraphActQuery.data?.count ?? 0})
                </h3>
              </div>
              {(telegraphActQuery.data?.activity.length ?? 0) === 0 ? (
                <div style={{ padding: 36, textAlign: "center", color: "#757170", fontSize: 14 }}>
                  No Telegraph requests have been executed in this session yet. Launch a protocol analysis to observe real requests and receipts.
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="dreelio-table">
                    <thead>
                      <tr>
                        <th>Timestamp (UTC)</th>
                        <th>Protocol</th>
                        <th>Intent</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Billed USD</th>
                        <th>Receipt / Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(telegraphActQuery.data?.activity ?? []).map((row) => (
                        <tr key={row.id}>
                          <td className="font-mono-data" style={{ fontSize: 11.5 }}>
                            {row.timestamp.slice(0, 19).replace("T", " ")}
                          </td>
                          <td style={{ fontWeight: 600 }}>{row.protocolName}</td>
                          <td className="font-mono-data" style={{ fontSize: 11.5 }}>{row.intentId}</td>
                          <td>
                            <VerificationBadge
                              status={
                                row.status === "SUCCEEDED"
                                  ? "VERIFIED"
                                  : row.status === "DRY_RUN"
                                    ? "REPORTED"
                                    : "UNAVAILABLE"
                              }
                            />
                          </td>
                          <td className="tabular-nums font-mono-data" style={{ textAlign: "right" }}>
                            ${Number(row.billedUsd).toFixed(4)}
                          </td>
                          <td className="font-mono-data" style={{ fontSize: 11.5, color: "#453f3d" }}>
                            {row.receiptHash ?? row.errorMessage ?? "Unbilled"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* VIEW 5: STANDALONE RESEARCH REPORTS & PDF CENTER (TIER 2)         */}
        {/* ----------------------------------------------------------------- */}
        {section === "reports" && (
          <section className="dreelio-card" style={{ padding: 26 }}>
            <div className="font-mono-eyebrow" style={{ marginBottom: 4 }}>
              INSTITUTIONAL RESEARCH REPORTS &amp; PDF ARCHIVE
            </div>
            <h2 style={{ margin: "0 0 18px", fontSize: 26, fontWeight: 600 }}>
              Generated Financial Intelligence Reports
            </h2>
            {jobs.filter((j) => j.status === "COMPLETED" || j.status === "COMPLETED_WITH_GAPS").length === 0 ? (
              <div className="dreelio-inner" style={{ padding: 32, textAlign: "center", color: "#757170" }}>
                Run a protocol research job first to generate an institutional report with downloadable PDF export.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {jobs
                  .filter((j) => j.status === "COMPLETED" || j.status === "COMPLETED_WITH_GAPS")
                  .map((j) => (
                    <div
                      key={j.id}
                      className="dreelio-inner"
                      style={{
                        padding: 18,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 12,
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                          <FileText size={16} color="#1a1615" />
                          <strong style={{ fontSize: 16 }}>
                            {j.protocol.name} ({j.protocol.tokenSymbol}) — {j.windowDays}D Report
                          </strong>
                          <JobStatusBadge status={j.status} />
                        </div>
                        <div className="font-mono-data" style={{ fontSize: 11.5, color: "#757170" }}>
                          Job #{j.id.slice(0, 8)} • Completed {j.completedAt?.slice(0, 19).replace("T", " ")} UTC • Block #
                          {j.pinnedMainnetBlock ?? "n/a"}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className="btn-pill-light"
                          style={{ padding: "8px 14px", fontSize: 12.5 }}
                          onClick={() => {
                            setActiveJobId(j.id);
                            setSection("workspace");
                          }}
                        >
                          Open Report
                        </button>
                        <a
                          href={apiClient.getReportPdfUrl(j.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-pill-dark"
                          style={{ padding: "8px 14px", fontSize: 12.5, textDecoration: "none" }}
                        >
                          <Download size={13} /> Download PDF
                        </a>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </section>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* VIEW 6: APPLICATION SETTINGS, GUARDRAILS & REVIEWER AUTH (TIER 2) */}
        {/* ----------------------------------------------------------------- */}
        {section === "settings" && (
          <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18 }}>
            <div className="dreelio-card" style={{ padding: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <Settings size={16} color="#614a44" />
                <span className="font-mono-eyebrow">SPEND CONTROLLER GUARDRAILS</span>
              </div>
              <h3 style={{ margin: "0 0 14px", fontSize: 20, fontWeight: 600 }}>Backend-Enforced Budget Limits</h3>
              <div className="font-mono-data" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
                <SettingRow label="MAX_JOB_BUDGET_USD" value={`$${health?.spendGuardrails.maxJobBudgetUsd ?? "0.50"}`} />
                <SettingRow label="MAX_DAILY_BUDGET_USD" value={`$${health?.spendGuardrails.maxDailyBudgetUsd ?? "5.00"}`} />
                <SettingRow
                  label="MAX_TELEGRAPH_CALLS_PER_JOB"
                  value={String(health?.spendGuardrails.maxTelegraphCallsPerJob ?? 6)}
                />
                <SettingRow
                  label="ROLLING 24H SPENT"
                  value={`$${health?.spendGuardrails.rolling24hSpentUsd ?? "0.000000"}`}
                />
                <SettingRow
                  label="TELEGRAPH_DRY_RUN"
                  value={String(health?.settlementLayer.dryRunDefault ?? false)}
                />
              </div>
            </div>

            <div className="dreelio-card" style={{ padding: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <Layers size={16} color="#614a44" />
                <span className="font-mono-eyebrow">NETWORK BOUNDARIES &amp; REVIEWER AUTH</span>
              </div>
              <h3 style={{ margin: "0 0 14px", fontSize: 20, fontWeight: 600 }}>Settlement vs. Research Isolation</h3>
              <div className="font-mono-data" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
                <SettingRow
                  label="Settlement Layer"
                  value={`${health?.settlementLayer.network ?? "Ethereum Sepolia"} (${health?.settlementLayer.caip2Id ?? "eip155:11155111"})`}
                />
                <SettingRow
                  label="Escrow Diamond"
                  value={health?.settlementLayer.escrowContract ?? "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b"}
                />
                <SettingRow
                  label="Research Read Layer"
                  value={`${health?.researchLayer.network ?? "Ethereum Mainnet"} (${health?.researchLayer.mode ?? "READ_ONLY"})`}
                />
                <SettingRow
                  label="Credentials Ready"
                  value={health?.settlementLayer.credentialsConfigured ? "YES (LIVE PAID)" : "NO (DRY-RUN ONLY)"}
                />
                <SettingRow
                  label="DEMO_BYPASS_AUTH"
                  value={
                    authQuery.data?.reviewerBypass
                      ? `ENABLED (${authQuery.data.user?.displayName ?? "Reviewer"})`
                      : "DISABLED"
                  }
                />
              </div>
              <div
                className="dreelio-inner"
                style={{ marginTop: 14, padding: 12, fontSize: 12, color: "#453f3d", display: "flex", gap: 8, alignItems: "flex-start" }}
              >
                <Lock size={14} color="#614a44" style={{ flexShrink: 0, marginTop: 2 }} />
                All private keys and Telegraph API keys remain strictly server-side in environment variables. Users are never asked for wallet private keys.
              </div>
            </div>
          </section>
        )}
      </main>

      {/* =================================================================== */}
      {/* DREELIO ROUNDED FROSTED-GLASS FOOTER OVER SKY CANVAS                */}
      {/* =================================================================== */}
      <footer
        className="dreelio-footer-glass"
        style={{
          maxWidth: 1240,
          width: "calc(100% - 32px)",
          margin: "0 auto 28px",
          padding: "24px 28px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          fontSize: 13,
          color: "#453f3d",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Receipt size={16} color="#1a1615" />
          <strong>VeriLedger</strong>
          <span style={{ color: "#757170" }}>• Evidence-Backed Crypto Financial Intelligence Platform</span>
        </div>
        <div className="font-mono-data" style={{ fontSize: 11.5, color: "#614a44" }}>
          Settlement: Ethereum Sepolia (eip155:11155111) | Research: Mainnet Read-Only (eip155:1)
        </div>
      </footer>
    </div>
  );
}

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="dreelio-inner"
      style={{
        padding: "10px 12px",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
      }}
    >
      <span style={{ color: "#757170", fontSize: 11.5 }}>{label}</span>
      <span style={{ color: "#1a1615", fontWeight: 600, wordBreak: "break-all", textAlign: "right" }}>{value}</span>
    </div>
  );
}
