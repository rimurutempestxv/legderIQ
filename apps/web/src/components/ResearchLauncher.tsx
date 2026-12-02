"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Alert, Descriptions, Drawer, Modal, Tag, Tooltip } from "antd";
import { BookOpen, Check, Copy, FileText, Play, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import { VerificationBadge } from "./StatusBadge";

export type LauncherMode = "golden-path" | "custom-evm";
export type LookbackWindow = "7D" | "30D" | "90D";
export type ResearchNetworkSlug = "ethereum-mainnet" | "arbitrum-one" | "polygon-pos";

export interface ProtocolTarget {
  id: string;
  name: string;
  ticker: string;
  category: string;
  description: string;
  tokenContractLabel: string;
  address: string;
  protocolContractLabel: string;
  protocolContractAddress: string;
  networkLabel: string;
  capUsd: string;
  logoUrl: string;
}

export interface LaunchPayload {
  mode: LauncherMode;
  protocolId: string | null;
  targetName: string;
  tokenSymbol: string;
  address: string;
  networkSlug: ResearchNetworkSlug;
  defillamaSlug?: string;
  window: LookbackWindow;
  windowDays: 7 | 30 | 90;
  jobCapUsd: number;
  readChainId: number;
  settlementChainId: number;
}

export interface ResearchLauncherProps {
  mode?: LauncherMode;
  onModeChange?: (mode: LauncherMode) => void;
  windowRange?: LookbackWindow;
  onWindowRangeChange?: (window: LookbackWindow) => void;
  maxJobBudgetUsd?: string;
  telegraphLive?: boolean;
  remainingAudits24h?: number;
  dailyAuditLimit?: number;
  isLaunching?: boolean;
  errorMessage?: string | null;
  methodologyOpen?: boolean;
  onMethodologyOpenChange?: (open: boolean) => void;
  onLaunch?: (payload: LaunchPayload) => Promise<{ jobId?: string } | void> | void;
  onOpenJob?: (jobId: string) => void;
}

const GOLDEN_PATH_PROTOCOLS: ProtocolTarget[] = [
  {
    id: "uniswap-v3",
    name: "Uniswap v3",
    ticker: "UNI",
    category: "DECENTRALIZED EXCHANGE (AMM)",
    description:
      "Concentrated-liquidity AMM with multiple fee tiers (0.01%, 0.05%, 0.30%, 1.00%) on Ethereum Mainnet.",
    tokenContractLabel: "UNI Token (ERC-20)",
    address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    protocolContractLabel: "v3 Factory",
    protocolContractAddress: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
    networkLabel: "Mainnet (1)",
    capUsd: "$0.50 Cap",
    logoUrl: "/logos/uniswap.png",
  },
  {
    id: "aave-v3",
    name: "Aave v3",
    ticker: "AAVE",
    category: "DECENTRALIZED LENDING & BORROWING",
    description:
      "Non-custodial liquidity and lending protocol with upgradeable proxy contracts and reserve-factor protocol revenue.",
    tokenContractLabel: "AAVE Token (ERC-20)",
    address: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
    protocolContractLabel: "v3 Pool",
    protocolContractAddress: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2",
    networkLabel: "Mainnet (1)",
    capUsd: "$0.50 Cap",
    logoUrl: "/logos/aave.png",
  },
];

const SAMPLE_CUSTOM_CONTRACTS = [
  {
    label: "Lido stETH",
    name: "Lido DAO",
    symbol: "STETH",
    slug: "lido",
    address: "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84",
  },
  {
    label: "MakerDAO (MKR)",
    name: "MakerDAO",
    symbol: "MKR",
    slug: "makerdao",
    address: "0x9f8F72aA9304c8B593d555F12eF6589cC3A579A2",
  },
];

export const DATA_CLASSIFICATIONS = [
  {
    status: "VERIFIED" as const,
    summary:
      "Read directly from Ethereum Mainnet RPC via viem (ERC-20 totalSupply, decimals, proxy slots at a pinned block) or returned by a receipt-backed Telegraph miner.",
  },
  {
    status: "REPORTED" as const,
    summary:
      "Sourced from public protocol aggregators (DefiLlama dailyFees/dailyRevenue, CoinGecko spot price and circulating supply). Never conflated with direct chain reads.",
  },
  {
    status: "ESTIMATED" as const,
    summary:
      "Derived deterministically in decimal.js from upstream figures (take rate, growth deltas, annualized run-rates, P/F, P/S, FDV/Revenue, and confidence score).",
  },
  {
    status: "UNAVAILABLE" as const,
    summary:
      "Missing or undisclosed upstream inputs (such as fee-paying addresses or unreported deductions). Always left blank — never coerced to zero or guessed.",
  },
] as const;

export const SYSTEM_INVARIANTS = [
  {
    index: "01",
    eyebrow: "TESTNET SETTLEMENT × MAINNET READS",
    title: "Strict Network Separation",
    body: "Telegraph query fees settle exclusively on Ethereum Sepolia testnet (chainId 11155111). Base Sepolia fallback is rejected in code. Token supply & proxy audits read live Ethereum Mainnet (chainId 1) in read-only mode.",
    tag: "CHAIN_ID: 11155111 / 1",
  },
  {
    index: "02",
    eyebrow: "BOUNDED SPEND GUARDRAILS",
    title: "SHA-256 Idempotent Spend Caps",
    body: "The backend Payment Controller enforces per-job ($0.50), rolling 24h platform ($5.00), and per-user daily limits, releasing reservations automatically on failed or timed-out queries.",
    tag: "MAX_JOB_BUDGET_USD = 0.50",
  },
  {
    index: "03",
    eyebrow: "ZERO FLOAT DRIFT",
    title: "Deterministic decimal.js Math",
    body: "All fees, take rates, valuation multiples, and 6/8/18-decimal token supplies are calculated in fixed-point decimal.js; missing upstream figures stay explicitly UNAVAILABLE.",
    tag: "PRECISION: FIXED-POINT",
  },
  {
    index: "04",
    eyebrow: "OPERATOR INDEPENDENCE",
    title: "Unique Operator-Host Tracking",
    body: "Every EvidenceRecord tracks the miner's normalized operatorHost so two miners sharing infrastructure are never counted as independent corroboration.",
    tag: "QUORUM: UNIQUE_HOST",
  },
] as const;

const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function windowToDays(w: LookbackWindow): 7 | 30 | 90 {
  if (w === "7D") return 7;
  if (w === "90D") return 90;
  return 30;
}

function ProtocolLogo({
  src,
  alt,
  active,
  size = 38,
}: {
  src: string;
  alt: string;
  active: boolean;
  size?: number;
}) {
  return (
    <div
      className={`liq-rl-monogram ${active ? "is-active" : ""}`}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          borderRadius: "9999px",
          display: "block",
        }}
      />
    </div>
  );
}

export default function ResearchLauncher({
  mode: controlledMode,
  onModeChange,
  windowRange: controlledWindow,
  onWindowRangeChange,
  maxJobBudgetUsd = "0.50",
  telegraphLive = false,
  remainingAudits24h,
  dailyAuditLimit,
  isLaunching: externalLaunching = false,
  errorMessage,
  methodologyOpen: controlledMethodologyOpen,
  onMethodologyOpenChange,
  onLaunch,
  onOpenJob,
}: ResearchLauncherProps) {
  const [internalMode, setInternalMode] = useState<LauncherMode>("golden-path");
  const [internalWindow, setInternalWindow] = useState<LookbackWindow>("30D");
  const [selectedProtocolId, setSelectedProtocolId] = useState<string>(GOLDEN_PATH_PROTOCOLS[0]!.id);
  const [customAddress, setCustomAddress] = useState<string>("");
  const [customName, setCustomName] = useState<string>("");
  const [customSymbol, setCustomSymbol] = useState<string>("");
  const [customNetwork, setCustomNetwork] = useState<ResearchNetworkSlug>("ethereum-mainnet");
  const [customSlug, setCustomSlug] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [internalDrawerOpen, setInternalDrawerOpen] = useState<boolean>(false);
  const [sampleReportOpen, setSampleReportOpen] = useState<boolean>(false);
  const [localLaunching, setLocalLaunching] = useState<boolean>(false);
  const [lastReceipt, setLastReceipt] = useState<{
    jobId: string;
    target: string;
    window: LookbackWindow;
    timestamp: string;
  } | null>(null);

  const isDrawerOpen = controlledMethodologyOpen ?? internalDrawerOpen;
  const setIsDrawerOpen = (next: boolean) => {
    if (controlledMethodologyOpen === undefined) setInternalDrawerOpen(next);
    onMethodologyOpenChange?.(next);
  };

  const mode = controlledMode ?? internalMode;
  const setMode = (next: LauncherMode) => {
    if (controlledMode === undefined) setInternalMode(next);
    onModeChange?.(next);
  };

  const windowRange = controlledWindow ?? internalWindow;
  const setWindowRange = (next: LookbackWindow) => {
    if (controlledWindow === undefined) setInternalWindow(next);
    onWindowRangeChange?.(next);
  };

  const isLaunching = externalLaunching || localLaunching;

  const selectedProtocol = useMemo(
    () => GOLDEN_PATH_PROTOCOLS.find((p) => p.id === selectedProtocolId) ?? GOLDEN_PATH_PROTOCOLS[0]!,
    [selectedProtocolId],
  );

  const trimmedCustomAddress = customAddress.trim();
  const isCustomAddressValid = EVM_ADDRESS_REGEX.test(trimmedCustomAddress);
  const canLaunch = mode === "golden-path" || isCustomAddressValid;

  const activeSpec = useMemo(() => {
    if (mode === "golden-path") {
      return {
        targetName: `${selectedProtocol.name} (${selectedProtocol.ticker})`,
        tokenSymbol: selectedProtocol.ticker,
        address: selectedProtocol.address,
        protocolId: selectedProtocol.id,
        networkSlug: "ethereum-mainnet" as ResearchNetworkSlug,
        defillamaSlug: undefined as string | undefined,
      };
    }
    const inferredName = customName.trim() || "Custom EVM Contract";
    const inferredSymbol = (customSymbol.trim() || "TOKEN").toUpperCase();
    return {
      targetName: isCustomAddressValid ? `${inferredName} (${inferredSymbol})` : "Awaiting Valid EVM Address",
      tokenSymbol: inferredSymbol,
      address: isCustomAddressValid ? trimmedCustomAddress : "0x…",
      protocolId: null,
      networkSlug: customNetwork,
      defillamaSlug: customSlug.trim() ? customSlug.trim().toLowerCase() : undefined,
    };
  }, [
    mode,
    selectedProtocol,
    isCustomAddressValid,
    trimmedCustomAddress,
    customName,
    customSymbol,
    customNetwork,
    customSlug,
  ]);

  const handleCopy = async (e: React.MouseEvent, id: string, value: string) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1500);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handleLaunch = useCallback(async () => {
    if (!canLaunch || isLaunching) return;

    setLocalLaunching(true);
    const readChainId =
      activeSpec.networkSlug === "arbitrum-one"
        ? 42161
        : activeSpec.networkSlug === "polygon-pos"
          ? 137
          : 1;

    const payload: LaunchPayload = {
      mode,
      protocolId: activeSpec.protocolId,
      targetName: mode === "golden-path" ? selectedProtocol.name : customName.trim() || "Custom EVM Contract",
      tokenSymbol: activeSpec.tokenSymbol,
      address: activeSpec.address,
      networkSlug: activeSpec.networkSlug,
      defillamaSlug: activeSpec.defillamaSlug,
      window: windowRange,
      windowDays: windowToDays(windowRange),
      jobCapUsd: Number(maxJobBudgetUsd) || 0.5,
      readChainId,
      settlementChainId: 11155111,
    };

    try {
      const result = await onLaunch?.(payload);
      if (result?.jobId) {
        setLastReceipt({
          jobId: result.jobId,
          target: activeSpec.targetName,
          window: windowRange,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        });
      }
    } finally {
      setLocalLaunching(false);
    }
  }, [
    canLaunch,
    isLaunching,
    mode,
    activeSpec,
    selectedProtocol.name,
    customName,
    windowRange,
    maxJobBudgetUsd,
    onLaunch,
  ]);

  // Keyboard shortcuts: Cmd/Ctrl + Enter to launch, Escape to close invariants drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isDrawerOpen) {
        setIsDrawerOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !isDrawerOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "TEXTAREA") return;
        e.preventDefault();
        void handleLaunch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen, handleLaunch]);

  return (
    <div id="liq-launcher" className="liq-rl-root" data-slot="research-launcher">
      <MagicCard radius={18} gradientSize={340}>
        <div className="liq-rl-shell">
          {/* Command Header & Controls */}
          <div className="liq-rl-header">
            <div className="liq-rl-title-col">
              <span className="liq-eyebrow">ON-CHAIN AUDIT LAUNCHER</span>
              <h2 className="liq-rl-heading">
                Select a Pre-Configured Protocol or Audit Any ERC-20 Contract
              </h2>
              <p className="liq-rl-sub">
                Direct read-only Ethereum Mainnet RPC checks paired with receipt-backed{" "}
                <Tooltip title="Telegraph Protocol: decentralized marketplace of independent data miners paid per query via Ethereum Sepolia testnet escrow.">
                  <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                    Telegraph Protocol
                  </span>
                </Tooltip>{" "}
                queries settled on Sepolia testnet.
              </p>
              <div
                className="liq-mono"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 10,
                  marginTop: 10,
                  fontSize: 11.5,
                  color: "var(--liq-ink-muted)",
                }}
              >
                <span>
                  <strong style={{ color: "var(--ink)" }}>{GOLDEN_PATH_PROTOCOLS.length}</strong> Pre-Configured Protocols
                </span>
                <span aria-hidden="true">·</span>
                <Tooltip
                  title={
                    telegraphLive
                      ? "Live Ethereum Sepolia testnet escrow is active for paid Telegraph miner queries."
                      : "Unpaid Probe Mode: checks live Telegraph HTTP 402 pricing without spending testnet USDC."
                  }
                >
                  <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                    Settlement:{" "}
                    <strong style={{ color: telegraphLive ? "var(--green)" : "var(--ink)" }}>
                      {telegraphLive ? "Live Sepolia Testnet" : "Unpaid Probe Mode"}
                    </strong>
                  </span>
                </Tooltip>
                {typeof remainingAudits24h === "number" && typeof dailyAuditLimit === "number" && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      24H Allowance:{" "}
                      <strong style={{ color: remainingAudits24h === 0 ? "#dc2626" : "var(--green)" }}>
                        {remainingAudits24h}/{dailyAuditLimit} audits left
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="liq-rl-controls">
              {/* Mode Switcher */}
              <div role="tablist" aria-label="Target Mode" className="liq-rl-seg">
                {(
                  [
                    {
                      id: "golden-path",
                      label: "Pre-Configured",
                      tip: "Uniswap v3 & Aave v3 with verified Mainnet ERC-20 token contracts, core protocol contracts, and DefiLlama fee slugs.",
                    },
                    {
                      id: "custom-evm",
                      label: "Custom ERC-20",
                      tip: "Audit any ERC-20 token contract on Ethereum Mainnet, Arbitrum One, or Polygon PoS.",
                    },
                  ] as const
                ).map((tab) => {
                  const active = mode === tab.id;
                  return (
                    <Tooltip key={tab.id} title={tab.tip}>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setMode(tab.id)}
                        className={`liq-rl-seg-btn ${active ? "is-active" : ""}`}
                      >
                        {tab.label}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>

              {/* Lookback Window Switcher */}
              <div role="radiogroup" aria-label="Lookback Window" className="liq-rl-seg liq-mono">
                {(["7D", "30D", "90D"] as LookbackWindow[]).map((w) => {
                  const active = windowRange === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setWindowRange(w)}
                      className={`liq-rl-seg-btn is-compact ${active ? "is-active" : ""}`}
                    >
                      {w}
                    </button>
                  );
                })}
              </div>

              {/* Sample Report Preview Trigger */}
              <Tooltip title="Inspect a real recorded Uniswap v3 audit output (Mainnet supply check, valuation multiples, and Sepolia receipts) without waiting.">
                <button
                  type="button"
                  className="liq-rl-invariants-btn"
                  onClick={() => setSampleReportOpen(true)}
                >
                  <FileText size={13.5} />
                  <span>Sample Report</span>
                </button>
              </Tooltip>

              {/* Methodology & Guardrails Drawer Trigger */}
              <Tooltip title="Read how metrics are verified, reported, or marked UNAVAILABLE, plus the hard spend caps enforced on every audit.">
                <button
                  type="button"
                  className="liq-rl-invariants-btn"
                  onClick={() => setIsDrawerOpen(true)}
                >
                  <BookOpen size={13.5} />
                  <span>Methodology</span>
                </button>
              </Tooltip>

              {/* Docs Link */}
              <a
                href="https://github.com/rimurutempestxv/legderIQ/blob/main/docs/REVIEWER_GUIDE.md"
                target="_blank"
                rel="noopener noreferrer"
                className="liq-rl-invariants-btn"
                style={{ textDecoration: "none" }}
              >
                <span>Docs</span>
                <ArrowUpRight size={13} />
              </a>
            </div>
          </div>

          {/* Body: Golden-Path Selectable Cards OR Custom EVM Form */}
          <div className="liq-rl-body">
            {mode === "golden-path" ? (
              <div className="liq-rl-grid">
                {GOLDEN_PATH_PROTOCOLS.map((proto) => {
                  const active = proto.id === selectedProtocolId;
                  return (
                    <MagicCard
                      key={proto.id}
                      radius={15}
                      gradientSize={240}
                      className={`liq-rl-proto-magic ${active ? "is-selected" : ""}`}
                      onClick={() => setSelectedProtocolId(proto.id)}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={active}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedProtocolId(proto.id);
                          }
                        }}
                        className={`liq-rl-proto-card ${active ? "is-selected" : ""}`}
                      >
                        <div className="liq-rl-proto-top">
                          <div className="liq-rl-proto-ident">
                            <ProtocolLogo src={proto.logoUrl} alt={`${proto.name} logo`} active={active} />
                            <div style={{ minWidth: 0 }}>
                              <div className="liq-eyebrow" style={{ fontSize: 9.5 }}>
                                {proto.category}
                              </div>
                              <div className="liq-rl-proto-name">
                                <span>{proto.name}</span>
                                <span className="liq-rl-ticker liq-mono">{proto.ticker}</span>
                              </div>
                            </div>
                          </div>
                          <VerificationBadge status="VERIFIED" />
                        </div>

                        <p className="liq-rl-proto-desc">{proto.description}</p>

                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div className="liq-rl-addr-row">
                            <span
                              className="liq-mono"
                              style={{
                                fontSize: 10,
                                fontWeight: 600,
                                textTransform: "uppercase",
                                letterSpacing: "0.04em",
                                color: "var(--liq-ink-muted)",
                                flexShrink: 0,
                              }}
                            >
                              {proto.tokenContractLabel}
                            </span>
                            <code className="liq-rl-addr liq-mono">{proto.address}</code>
                            <button
                              type="button"
                              className="liq-rl-copy-btn"
                              aria-label={`Copy ${proto.tokenContractLabel} address`}
                              onClick={(e) => void handleCopy(e, `${proto.id}-token`, proto.address)}
                            >
                              {copiedId === `${proto.id}-token` ? <Check size={12.5} /> : <Copy size={12.5} />}
                              <span>{copiedId === `${proto.id}-token` ? "Copied" : "Copy"}</span>
                            </button>
                          </div>
                          <div
                            className="liq-mono"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              fontSize: 11,
                              color: "var(--liq-ink-muted)",
                              paddingInline: 4,
                            }}
                          >
                            <span>
                              Core Protocol ({proto.protocolContractLabel}):{" "}
                              <code style={{ color: "var(--ink)" }}>
                                {proto.protocolContractAddress.slice(0, 8)}…{proto.protocolContractAddress.slice(-6)}
                              </code>
                            </span>
                            <button
                              type="button"
                              className="liq-rl-copy-btn"
                              style={{ padding: "1px 6px", fontSize: 10.5 }}
                              aria-label={`Copy ${proto.protocolContractLabel} address`}
                              onClick={(e) =>
                                void handleCopy(e, `${proto.id}-core`, proto.protocolContractAddress)
                              }
                            >
                              {copiedId === `${proto.id}-core` ? <Check size={11} /> : <Copy size={11} />}
                              <span>{copiedId === `${proto.id}-core` ? "Copied" : "Copy"}</span>
                            </button>
                          </div>
                        </div>

                        <div className="liq-rl-proto-foot">
                          <div className="liq-rl-meta-chips liq-mono">
                            <span className="liq-rl-meta-chip">{proto.networkLabel}</span>
                            <span className="liq-rl-meta-chip">
                              ${maxJobBudgetUsd} Cap
                            </span>
                          </div>
                          <span className={`liq-rl-select-pill ${active ? "is-selected" : ""}`}>
                            {active ? (
                              <>
                                <Check size={12} />
                                <span>Selected</span>
                              </>
                            ) : (
                              <span>Select target</span>
                            )}
                          </span>
                        </div>
                      </div>
                    </MagicCard>
                  );
                })}
              </div>
            ) : (
              <div className="liq-rl-custom">
                <div className="liq-rl-custom-samples">
                  <span className="liq-eyebrow">SAMPLE MAINNET CONTRACTS</span>
                  <div className="liq-rl-sample-chips">
                    {SAMPLE_CUSTOM_CONTRACTS.map((sample) => (
                      <button
                        key={sample.address}
                        type="button"
                        className="liq-rl-sample-chip"
                        onClick={() => {
                          setCustomAddress(sample.address);
                          setCustomName(sample.name);
                          setCustomSymbol(sample.symbol);
                          setCustomSlug(sample.slug);
                          setCustomNetwork("ethereum-mainnet");
                        }}
                      >
                        <span>{sample.label}</span>
                        <code className="liq-mono">
                          {sample.address.slice(0, 6)}…{sample.address.slice(-4)}
                        </code>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="liq-rl-custom-grid">
                  <label className="liq-rl-field is-wide">
                    <span className="liq-rl-label">
                      ERC-20 Token Contract Address
                      {trimmedCustomAddress.length > 0 && (
                        <span
                          className={`liq-rl-valid-tag liq-mono ${
                            isCustomAddressValid ? "is-valid" : "is-invalid"
                          }`}
                        >
                          {isCustomAddressValid ? "VALID EVM ADDRESS" : "EXPECTS 0x + 40 HEX"}
                        </span>
                      )}
                    </span>
                    <input
                      type="text"
                      value={customAddress}
                      onChange={(e) => setCustomAddress(e.target.value)}
                      placeholder="0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84"
                      className="liq-rl-input liq-mono"
                    />
                  </label>

                  <label className="liq-rl-field">
                    <span className="liq-rl-label">Protocol Name</span>
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="e.g. Lido DAO"
                      className="liq-rl-input"
                    />
                  </label>

                  <label className="liq-rl-field">
                    <span className="liq-rl-label">Token Symbol</span>
                    <input
                      type="text"
                      value={customSymbol}
                      onChange={(e) => setCustomSymbol(e.target.value)}
                      placeholder="e.g. STETH"
                      className="liq-rl-input liq-mono"
                    />
                  </label>

                  <label className="liq-rl-field">
                    <span className="liq-rl-label">Read-Only Network</span>
                    <select
                      value={customNetwork}
                      onChange={(e) => setCustomNetwork(e.target.value as ResearchNetworkSlug)}
                      className="liq-rl-input"
                    >
                      <option value="ethereum-mainnet">Ethereum Mainnet (1)</option>
                      <option value="arbitrum-one">Arbitrum One (42161)</option>
                      <option value="polygon-pos">Polygon PoS (137)</option>
                    </select>
                  </label>

                  <label className="liq-rl-field">
                    <span className="liq-rl-label">DefiLlama Slug (Optional)</span>
                    <input
                      type="text"
                      value={customSlug}
                      onChange={(e) => setCustomSlug(e.target.value)}
                      placeholder="e.g. lido"
                      className="liq-rl-input liq-mono"
                    />
                  </label>
                </div>
              </div>
            )}

            {errorMessage && (
              <Alert style={{ marginTop: 14 }} type="error" showIcon message={errorMessage} />
            )}
          </div>

          {/* Execution Spec & Primary Launch Bar */}
          <div className="liq-rl-exec-bar">
            <div className="liq-rl-exec-spec">
              <div className="liq-rl-exec-target">
                {mode === "golden-path" ? (
                  <img
                    src={selectedProtocol.logoUrl}
                    alt={`${selectedProtocol.name} logo`}
                    width={20}
                    height={20}
                    style={{ borderRadius: "9999px", objectFit: "cover", display: "block", flexShrink: 0 }}
                  />
                ) : (
                  <span className="liq-rl-exec-dot" />
                )}
                <strong>{activeSpec.targetName}</strong>
                <code className="liq-rl-exec-addr liq-mono">
                  {activeSpec.address.length > 16
                    ? `${activeSpec.address.slice(0, 8)}…${activeSpec.address.slice(-6)}`
                    : activeSpec.address}
                </code>
              </div>
              <div className="liq-rl-exec-meta liq-mono">
                <span>Window: {windowRange}</span>
                <span>·</span>
                <span>Cap: ${maxJobBudgetUsd} Sepolia</span>
                <span>·</span>
                <span>Read: Mainnet RO</span>
              </div>
            </div>

            <div className="liq-rl-exec-actions">
              <Button
                variant="accent"
                size="default"
                disabled={!canLaunch}
                loading={isLaunching}
                onClick={() => void handleLaunch()}
              >
                <Play />
                <span>Launch {windowRange} Analysis</span>
                <span className="liq-rl-kbd liq-mono" aria-hidden="true">
                  ⌘↵
                </span>
              </Button>
            </div>
          </div>

          {/* Visible Plain-English Key Terms Strip (never requires hover to understand) */}
          <div
            style={{
              padding: "10px 18px",
              borderTop: "1px solid var(--liq-border)",
              fontSize: 11.5,
              lineHeight: 1.55,
              color: "var(--liq-ink-muted)",
              display: "flex",
              flexWrap: "wrap",
              gap: "6px 14px",
            }}
          >
            <span>
              <strong style={{ color: "var(--ink)" }}>Telegraph:</strong> marketplace of independent data miners
            </span>
            <span>
              <strong style={{ color: "var(--ink)" }}>Epoch:</strong> 3-hour miner ranking cycle
            </span>
            <span>
              <strong style={{ color: "var(--ink)" }}>Intents:</strong> standardized on-chain queries (supply, holders, wash risk)
            </span>
            <span>
              <strong style={{ color: "var(--ink)" }}>Sepolia Escrow:</strong> testnet payment rail (reads come from Ethereum Mainnet)
            </span>
          </div>

          {/* Live Job Dispatch Receipt */}
          {lastReceipt && (
            <div className="liq-rl-receipt" role="status">
              <div className="liq-rl-receipt-left">
                <span className="liq-emerald-dot" />
                <span className="liq-mono">
                  Dispatched <strong>#{lastReceipt.jobId.slice(0, 8)}</strong> ·{" "}
                  {lastReceipt.target} ({lastReceipt.window}) at {lastReceipt.timestamp}
                </span>
              </div>
              {onOpenJob && (
                <button
                  type="button"
                  className="liq-rl-receipt-link"
                  onClick={() => onOpenJob(lastReceipt.jobId)}
                >
                  <span>Open Workspace</span>
                  <ArrowUpRight size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      </MagicCard>

      {/* Sample Audit Report Modal (Real Recorded Uniswap v3 Output) */}
      <Modal
        open={sampleReportOpen}
        onCancel={() => setSampleReportOpen(false)}
        footer={null}
        width={680}
        title={
          <div>
            <div className="liq-eyebrow">RECORDED LIVE AUDIT SNAPSHOT · UNISWAP V3 (30D)</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2 }}>
              Sample Evidence-Backed Protocol Report
            </div>
          </div>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 10 }}>
          <Alert
            type="info"
            showIcon
            message="Recorded from live Ethereum Mainnet RPC + DefiLlama + CoinGecko + Telegraph Sepolia run (0 gaps, $0.04 billed)"
            description="Launch your own live audit below to fetch fresh pinned-block data and export downloadable PDF, CSV, and JSON bundles."
          />

          <Descriptions bordered size="small" column={2}>
            <Descriptions.Item label="UNI Token (ERC-20)" span={2}>
              <code className="liq-mono">0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984</code>{" "}
              <Tag color="success" className="liq-mono">Mainnet viem VERIFIED</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Core Protocol (v3 Factory)" span={2}>
              <code className="liq-mono">0x1F98431c8aD98523631AE4a59f267346ea31F984</code>
            </Descriptions.Item>
            <Descriptions.Item label="Authoritative Total Supply">
              <strong className="liq-mono">1,000,000,000 UNI</strong>
            </Descriptions.Item>
            <Descriptions.Item label="Cross-Source Check">
              <Tag color="error" className="liq-mono">CONTRADICTION Δ 11.47%</Tag>
              <div style={{ fontSize: 11, color: "var(--liq-ink-muted)", marginTop: 2 }}>
                CoinGecko reported ~885.28M vs. Mainnet 1.00B
              </div>
            </Descriptions.Item>
            <Descriptions.Item label="Annualized Fee Run-Rate">
              <strong className="liq-mono">$650.32M</strong> <Tag className="liq-mono">ESTIMATED</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Annualized Revenue Run-Rate">
              <strong className="liq-mono">$79.12M</strong> <Tag className="liq-mono">ESTIMATED</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="P/F Ratio (MCap / Fees)">
              <strong className="liq-mono">4.50x</strong>
            </Descriptions.Item>
            <Descriptions.Item label="P/S Ratio (MCap / Revenue)">
              <strong className="liq-mono">36.98x</strong>
            </Descriptions.Item>
            <Descriptions.Item label="FDV / Revenue (On-Chain FDV)">
              <strong className="liq-mono">60.92x</strong>
            </Descriptions.Item>
            <Descriptions.Item label="Distinct Token Holders">
              <strong className="liq-mono">432,929</strong> <Tag color="success" className="liq-mono">Telegraph</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Sample Sepolia Receipt" span={2}>
              <code className="liq-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
                0xb231964cc3360a25c3b94bdfb1bbc29a30fc2da79b1e0ba132fba37be71601ff
              </code>
            </Descriptions.Item>
          </Descriptions>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button variant="outline" size="sm" onClick={() => setSampleReportOpen(false)}>
              Close
            </Button>
            <Button
              variant="accent"
              size="sm"
              onClick={() => {
                setSampleReportOpen(false);
                setMode("golden-path");
                setSelectedProtocolId("uniswap-v3");
                void handleLaunch();
              }}
            >
              <Play size={13} />
              <span>Run Fresh Live Audit</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Slide-Over Audit Methodology & Guardrails Drawer (Esc to close) */}
      <Drawer
        open={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={
          <div>
            <div className="liq-eyebrow">METHODOLOGY &amp; AUDIT GUARDRAILS</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginTop: 2 }}>
              How LedgerIQ Verifies &amp; Classifies Data
            </div>
          </div>
        }
        width={460}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="liq-eyebrow" style={{ fontSize: 10.5 }}>
              DATA CLASSIFICATION STANDARD
            </div>
            {DATA_CLASSIFICATIONS.map((item) => (
              <div key={item.status} className="liq-rl-drawer-item" style={{ padding: "10px 12px" }}>
                <div style={{ marginBottom: 5 }}>
                  <VerificationBadge status={item.status} />
                </div>
                <p className="liq-rl-inv-body" style={{ margin: 0 }}>
                  {item.summary}
                </p>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="liq-eyebrow" style={{ fontSize: 10.5 }}>
              ENFORCED EXECUTION RULES (INVARIANTS)
            </div>
            {SYSTEM_INVARIANTS.map((inv) => (
              <div key={inv.index} className="liq-rl-drawer-item">
                <div className="liq-rl-inv-head">
                  <span className="liq-rl-inv-num liq-mono">{inv.index}</span>
                  <span className="liq-eyebrow" style={{ fontSize: 10 }}>
                    {inv.eyebrow}
                  </span>
                </div>
                <div className="liq-rl-inv-title" style={{ marginTop: 6 }}>
                  {inv.title}
                </div>
                <p className="liq-rl-inv-body" style={{ marginTop: 4 }}>
                  {inv.body}
                </p>
                <span className="liq-rl-inv-tag liq-mono" style={{ marginTop: 8 }}>
                  {inv.tag}
                </span>
              </div>
            ))}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
