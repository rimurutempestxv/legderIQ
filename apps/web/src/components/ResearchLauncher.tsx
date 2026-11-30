"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Alert, Drawer } from "antd";
import { Check, Copy, Play, ShieldCheck, ArrowUpRight } from "lucide-react";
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
  address: string;
  networkLabel: string;
  capUsd: string;
  monogram: "UNI" | "AAVE";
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
  isLaunching?: boolean;
  errorMessage?: string | null;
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
    address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    networkLabel: "Mainnet (1)",
    capUsd: "$0.50 Cap",
    monogram: "UNI",
  },
  {
    id: "aave-v3",
    name: "Aave v3",
    ticker: "AAVE",
    category: "DECENTRALIZED LENDING & BORROWING",
    description:
      "Non-custodial liquidity and lending protocol with upgradeable proxy contracts and reserve-factor protocol revenue.",
    address: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
    networkLabel: "Mainnet (1)",
    capUsd: "$0.50 Cap",
    monogram: "AAVE",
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

export const SYSTEM_INVARIANTS = [
  {
    index: "01",
    eyebrow: "STRICT NETWORK SEPARATION",
    title: "Sepolia Escrow × Mainnet RO",
    body: "Telegraph payments settle strictly on Ethereum Sepolia (11155111). Base Sepolia fallback is rejected in code. Supply & proxy audits read Ethereum Mainnet (1).",
    tag: "CHAIN_ID: 11155111 / 1",
  },
  {
    index: "02",
    eyebrow: "BOUNDED AUTONOMY",
    title: "SHA-256 Idempotent Spend Caps",
    body: "Transactional Payment Controller enforces MAX_JOB_BUDGET_USD, rolling 24H limits, and releases reservations on failures with zero double-spend.",
    tag: "MAX_JOB_BUDGET_USD = 0.50",
  },
  {
    index: "03",
    eyebrow: "ZERO FLOAT DRIFT",
    title: "Deterministic decimal.js Math",
    body: "All fees, take rates, growth deltas, and 6/8/18-decimal token supplies are calculated deterministically; missing figures stay UNAVAILABLE.",
    tag: "PRECISION: FIXED-POINT",
  },
  {
    index: "04",
    eyebrow: "TRUE CORROBORATION",
    title: "Operator-Host Independence",
    body: "Every EvidenceRecord tracks normalized operatorHost so two miners sharing infrastructure never inflate corroboration counts.",
    tag: "QUORUM: UNIQUE_HOST",
  },
] as const;

const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function windowToDays(w: LookbackWindow): 7 | 30 | 90 {
  if (w === "7D") return 7;
  if (w === "90D") return 90;
  return 30;
}

function ProtocolMonogram({ type, active }: { type: "UNI" | "AAVE"; active: boolean }) {
  return (
    <div className={`liq-rl-monogram ${active ? "is-active" : ""}`}>
      {type === "UNI" ? (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M5 18L12 5l7 13" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8.5 13.5h7" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="7" />
          <path d="M9.5 15L12 8.5 14.5 15" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}

export default function ResearchLauncher({
  mode: controlledMode,
  onModeChange,
  windowRange: controlledWindow,
  onWindowRangeChange,
  maxJobBudgetUsd = "0.50",
  isLaunching: externalLaunching = false,
  errorMessage,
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
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [localLaunching, setLocalLaunching] = useState<boolean>(false);
  const [lastReceipt, setLastReceipt] = useState<{
    jobId: string;
    target: string;
    window: LookbackWindow;
    timestamp: string;
  } | null>(null);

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
              <span className="liq-eyebrow">AUTONOMOUS RESEARCH LAUNCHER</span>
              <h2 className="liq-rl-heading">
                Select a Golden-Path Protocol or Audit Any EVM Contract
              </h2>
              <p className="liq-rl-sub">
                Deterministic on-chain financial intelligence with bounded Sepolia settlement.
              </p>
            </div>

            <div className="liq-rl-controls">
              {/* Mode Switcher */}
              <div role="tablist" aria-label="Target Mode" className="liq-rl-seg">
                {(
                  [
                    { id: "golden-path", label: "Golden-Path" },
                    { id: "custom-evm", label: "Custom EVM" },
                  ] as const
                ).map((tab) => {
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMode(tab.id)}
                      className={`liq-rl-seg-btn ${active ? "is-active" : ""}`}
                    >
                      {tab.label}
                    </button>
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

              {/* Invariants Drawer Trigger */}
              <button
                type="button"
                className="liq-rl-invariants-btn"
                onClick={() => setIsDrawerOpen(true)}
              >
                <ShieldCheck size={13.5} />
                <span>Invariants</span>
              </button>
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
                            <ProtocolMonogram type={proto.monogram} active={active} />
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

                        <div className="liq-rl-addr-row">
                          <code className="liq-rl-addr liq-mono">{proto.address}</code>
                          <button
                            type="button"
                            className="liq-rl-copy-btn"
                            aria-label={`Copy ${proto.name} contract address`}
                            onClick={(e) => void handleCopy(e, proto.id, proto.address)}
                          >
                            {copiedId === proto.id ? <Check size={12.5} /> : <Copy size={12.5} />}
                            <span>{copiedId === proto.id ? "Copied" : "Copy"}</span>
                          </button>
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
                <span className="liq-rl-exec-dot" />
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

      {/* Numbered 4-Up Architecture Invariants Strip (01–04) */}
      <div className="liq-rl-invariants-grid">
        {SYSTEM_INVARIANTS.map((inv) => (
          <MagicCard key={inv.index} radius={15} gradientSize={200} style={{ height: "100%" }}>
            <div className="liq-rl-inv-card">
              <div className="liq-rl-inv-head">
                <span className="liq-rl-inv-num liq-mono">{inv.index}</span>
                <span className="liq-eyebrow" style={{ fontSize: 9.5 }}>
                  {inv.eyebrow}
                </span>
              </div>
              <h3 className="liq-rl-inv-title">{inv.title}</h3>
              <p className="liq-rl-inv-body">{inv.body}</p>
              <span className="liq-rl-inv-tag liq-mono">{inv.tag}</span>
            </div>
          </MagicCard>
        ))}
      </div>

      {/* Slide-Over System Invariants & Guardrails Drawer (Esc to close) */}
      <Drawer
        open={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={
          <div>
            <div className="liq-eyebrow">SYSTEM INVARIANTS &amp; EXECUTION GUARDRAILS</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginTop: 2 }}>
              LedgerIQ Bounded Autonomy Contract
            </div>
          </div>
        }
        width={440}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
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
      </Drawer>
    </div>
  );
}
