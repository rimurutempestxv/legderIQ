"use client";

import { Col, Row, Typography } from "antd";
import {
  ArrowDown,
  ArrowUpRight,
  Compass,
  FileSpreadsheet,
  Lock,
  Play,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import { RollingDigits } from "@/components/ui/approval-card";
import GlideMenu from "@/components/primitives/GlideMenu";

const { Paragraph, Text, Title } = Typography;

export interface HeroBannerProps {
  isDesktop: boolean;
  epochNumber?: number | string;
  totalIntents: number;
  goldenCount: number;
  sessionJobsCount: number;
  spent24hUsd: string;
  maxDailyUsd: string;
  credentialsConfigured: boolean;
  isLaunching: boolean;
  onLaunchUniswap: () => void;
  onExploreOverview: () => void;
  onOpenDiscovery: () => void;
  onOpenTelegraph: () => void;
}

export function HeroBanner({
  isDesktop,
  epochNumber,
  totalIntents,
  goldenCount,
  sessionJobsCount,
  spent24hUsd,
  maxDailyUsd,
  credentialsConfigured,
  isLaunching,
  onLaunchUniswap,
  onExploreOverview,
  onOpenDiscovery,
  onOpenTelegraph,
}: HeroBannerProps) {
  return (
    <section aria-label="LedgerIQ Hero" data-slot="hero-banner">
      <MagicCard
        radius={22}
        gradientSize={380}
        className="liq-hero-shell"
      >
        <div className="liq-hero-inner">
          {/* Subtle architectural blueprint mesh inside hero */}
          <div className="liq-hero-mesh" aria-hidden="true" />

          <Row gutter={[36, 28]} align="middle" style={{ position: "relative", zIndex: 2 }}>
            {/* Left Column: Editorial Positioning & Primary Actions */}
            <Col xs={24} lg={13}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 18 }}>
                <span className="liq-emerald-pill">
                  <span className="liq-emerald-dot" />
                  <span>
                    TELEGRAPH EPOCH #{epochNumber ?? "…"} · {totalIntents} CANONICAL INTENTS
                  </span>
                </span>
                <span className="liq-hero-tag">INSTITUTIONAL EDITION</span>
              </div>

              <Title
                level={1}
                style={{
                  margin: "0 0 16px",
                  fontSize: isDesktop ? 48 : 30,
                  fontWeight: 600,
                  lineHeight: 1.08,
                  letterSpacing: "-0.04em",
                  color: "var(--ink)",
                }}
              >
                Auditable financial statements for on-chain protocols.
              </Title>

              <Paragraph
                style={{
                  fontSize: isDesktop ? 16 : 14.5,
                  lineHeight: 1.62,
                  color: "var(--ink-2)",
                  maxWidth: 560,
                  marginBottom: 24,
                }}
              >
                LedgerIQ synthesizes deterministic <Text code>decimal.js</Text> token income
                statements from autonomous <strong>Telegraph Protocol</strong> Sepolia escrow
                queries, live read-only <strong>Ethereum Mainnet</strong> <Text code>viem</Text>{" "}
                supply &amp; proxy audits, and verifiable DefiLlama / CoinGecko baselines.
              </Paragraph>

              <div className="liq-hero-actions" style={{ marginBottom: 24 }}>
                <Button
                  variant="accent"
                  size="lg"
                  loading={isLaunching}
                  onClick={onLaunchUniswap}
                >
                  <Play />
                  <span>Run Uniswap v3 Audit</span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={onExploreOverview}
                >
                  <span>Explore Overview</span>
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="lg"
                  onClick={onOpenDiscovery}
                >
                  <Compass />
                  <span>Protocol Directory</span>
                </Button>
              </div>

              {/* Architectural Trust Proof Bar */}
              <div className="liq-hero-proofs">
                <span className="liq-hero-proof-chip">
                  <ShieldCheck size={13} />
                  <span>Sepolia Escrow (11155111)</span>
                </span>
                <span className="liq-hero-proof-chip">
                  <Lock size={13} />
                  <span>Mainnet RO (1)</span>
                </span>
                <span className="liq-hero-proof-chip">
                  <FileSpreadsheet size={13} />
                  <span>decimal.js Zero-Drift</span>
                </span>
              </div>
            </Col>

            {/* Right Column: Live Institutional Verification Architecture Preview */}
            <Col xs={24} lg={11}>
              <MagicCard radius={18} gradientSize={260} className="liq-hero-terminal-wrap">
                <div className="liq-hero-terminal">
                  <div className="liq-hero-terminal-head">
                    <span className="liq-hero-terminal-title">
                      <Terminal size={13} />
                      <span>LIVE VERIFICATION ENGINE</span>
                    </span>
                    <span className="liq-emerald-pill" style={{ padding: "3px 9px", fontSize: 10 }}>
                      <span className="liq-emerald-dot" />
                      <span>{credentialsConfigured ? "PAID READY" : "DRY-RUN PROBE"}</span>
                    </span>
                  </div>

                  {/* Live Odometer Metrics Grid */}
                  <div className="liq-hero-metrics">
                    <div className="liq-hero-metric-box">
                      <span className="liq-hero-metric-num">
                        <RollingDigits value={String(totalIntents)} />
                      </span>
                      <span className="liq-hero-metric-lbl">Telegraph Intents</span>
                    </div>
                    <div className="liq-hero-metric-box">
                      <span className="liq-hero-metric-num">
                        <RollingDigits value={String(goldenCount)} /> live
                      </span>
                      <span className="liq-hero-metric-lbl">Golden Targets</span>
                    </div>
                    <div className="liq-hero-metric-box">
                      <span className="liq-hero-metric-num">
                        <RollingDigits value={String(sessionJobsCount)} />
                      </span>
                      <span className="liq-hero-metric-lbl">Session Runs</span>
                    </div>
                  </div>

                  {/* Interactive 3-Stage Pipeline Stack using GlideMenu */}
                  <div className="liq-hero-pipeline">
                    <div className="liq-eyebrow" style={{ marginBottom: 6 }}>
                      DETERMINISTIC AUDIT PIPELINE
                    </div>
                    <GlideMenu>
                      <button
                        type="button"
                        data-menu-row
                        className="liq-hero-pipe-row"
                        onClick={onOpenTelegraph}
                      >
                        <span className="liq-hero-pipe-step">01</span>
                        <span className="liq-hero-pipe-body">
                          <strong>Telegraph Sepolia Settlement</strong>
                          <span>eip155:11155111 · HTTP 402 escrow &amp; SHA-256 caps</span>
                        </span>
                        <ArrowUpRight size={14} className="liq-hero-pipe-arrow" />
                      </button>

                      <button
                        type="button"
                        data-menu-row
                        className="liq-hero-pipe-row"
                        onClick={onOpenDiscovery}
                      >
                        <span className="liq-hero-pipe-step">02</span>
                        <span className="liq-hero-pipe-body">
                          <strong>Ethereum Mainnet Read-Only</strong>
                          <span>Pinned-block viem supply, decimals &amp; EIP-1967 proxy</span>
                        </span>
                        <ArrowUpRight size={14} className="liq-hero-pipe-arrow" />
                      </button>

                      <button
                        type="button"
                        data-menu-row
                        className="liq-hero-pipe-row"
                        onClick={onExploreOverview}
                      >
                        <span className="liq-hero-pipe-step">03</span>
                        <span className="liq-hero-pipe-body">
                          <strong>Evidence Ledger &amp; PDF Export</strong>
                          <span>decimal.js P&amp;L, wash indicators &amp; raw receipts</span>
                        </span>
                        <ArrowUpRight size={14} className="liq-hero-pipe-arrow" />
                      </button>
                    </GlideMenu>
                  </div>

                  <div className="liq-hero-terminal-foot">
                    <span className="liq-mono">24H SPEND GUARDRAIL</span>
                    <strong className="liq-mono">
                      ${spent24hUsd} / ${maxDailyUsd} USD
                    </strong>
                  </div>
                </div>
              </MagicCard>
            </Col>
          </Row>
        </div>
      </MagicCard>
    </section>
  );
}
