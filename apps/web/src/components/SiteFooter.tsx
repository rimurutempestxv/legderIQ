"use client";

import { Col, Row, Typography } from "antd";
import { ArrowUpRight, Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";

const { Text } = Typography;

export type FooterNavSection =
  | "overview"
  | "workspace"
  | "discovery"
  | "telegraph"
  | "reports"
  | "settings";

export interface SiteFooterProps {
  mode: "light" | "dark";
  onToggleMode: () => void;
  onNavigate: (section: FooterNavSection) => void;
  onLaunchProtocol: (slug: string) => void;
  onOpenCustomLauncher: () => void;
  onOpenCommandPalette: () => void;
  escrowContract?: string;
}

export function SiteFooter({
  mode,
  onToggleMode,
  onNavigate,
  onLaunchProtocol,
  onOpenCustomLauncher,
  onOpenCommandPalette,
  escrowContract = "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
}: SiteFooterProps) {
  const shortContract = `${escrowContract.slice(0, 6)}…${escrowContract.slice(-4)}`;

  return (
    <footer className="liq-footer" data-slot="site-footer">
      <div className="liq-footer-inner">
        <Row gutter={[32, 28]}>
          {/* Col 1: Brand & Institutional Positioning */}
          <Col xs={24} lg={9}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className="liq-footer-brand-icon">
                <ShieldCheck size={16} />
              </span>
              <div>
                <div className="liq-footer-brand-name">LedgerIQ</div>
                <div className="liq-eyebrow" style={{ fontSize: 9.5 }}>
                  CRYPTO FINANCIAL INTELLIGENCE
                </div>
              </div>
            </div>

            <p className="liq-footer-desc">
              Evidence-backed token income statements, deterministic <code>decimal.js</code>{" "}
              accounting, live read-only Ethereum Mainnet supply verification, and auditable
              Telegraph Protocol Sepolia receipts — with zero fabricated metrics.
            </p>

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 14 }}>
              <div className="liq-network-bar" style={{ height: 30, padding: "0 10px", fontSize: 10.5 }}>
                <span className="liq-network-seg is-emerald">
                  <span className="liq-emerald-dot" />
                  <span>Sepolia 11155111</span>
                </span>
                <span className="liq-network-sep" aria-hidden="true" />
                <span className="liq-network-seg is-muted">
                  <span className="liq-ink-dot" />
                  <span>Mainnet RO</span>
                </span>
              </div>

              <Button variant="outline" size="sm" onClick={onToggleMode}>
                {mode === "light" ? <Moon /> : <Sun />}
                <span>{mode === "light" ? "Dark Mode" : "Light Mode"}</span>
              </Button>
            </div>
          </Col>

          {/* Col 2: Platform Views */}
          <Col xs={12} sm={8} lg={5}>
            <div className="liq-footer-heading">Platform</div>
            <ul className="liq-footer-list">
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("overview")}>
                  Overview Dashboard
                </button>
              </li>
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("workspace")}>
                  Research Workspace
                </button>
              </li>
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("discovery")}>
                  Protocol Discovery
                </button>
              </li>
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("telegraph")}>
                  Telegraph Receipts
                </button>
              </li>
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("reports")}>
                  Reports &amp; PDF Archive
                </button>
              </li>
              <li>
                <button type="button" className="liq-footer-link" onClick={() => onNavigate("settings")}>
                  Guardrails &amp; Settings
                </button>
              </li>
            </ul>
          </Col>

          {/* Col 3: Research Actions */}
          <Col xs={12} sm={8} lg={5}>
            <div className="liq-footer-heading">Quick Audits</div>
            <ul className="liq-footer-list">
              <li>
                <button
                  type="button"
                  className="liq-footer-link"
                  onClick={() => onLaunchProtocol("uniswap-v3")}
                >
                  Uniswap v3 (UNI) Audit
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="liq-footer-link"
                  onClick={() => onLaunchProtocol("aave-v3")}
                >
                  Aave v3 (AAVE) Audit
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="liq-footer-link"
                  onClick={onOpenCustomLauncher}
                >
                  Custom EVM Contract
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="liq-footer-link"
                  onClick={onOpenCommandPalette}
                >
                  Command Palette (⌘K)
                </button>
              </li>
            </ul>
          </Col>

          {/* Col 4: Infrastructure & Provenance */}
          <Col xs={24} sm={8} lg={5}>
            <div className="liq-footer-heading">Infrastructure</div>
            <ul className="liq-footer-list">
              <li>
                <a
                  href="https://github.com/rimurutempestxv/veriledger-crypto-intel"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liq-footer-link"
                >
                  <span>GitHub Repository</span>
                  <ArrowUpRight size={12} />
                </a>
              </li>
              <li>
                <a
                  href="https://devnode.telegraphprotocol.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liq-footer-link"
                >
                  <span>Telegraph DevNode</span>
                  <ArrowUpRight size={12} />
                </a>
              </li>
              <li className="liq-footer-meta-item">
                <span>Escrow Diamond</span>
                <Text copyable={{ text: escrowContract }} className="liq-mono" style={{ fontSize: 11.5 }}>
                  {shortContract}
                </Text>
              </li>
              <li className="liq-footer-meta-item">
                <span>Precision Engine</span>
                <span className="liq-mono">decimal.js</span>
              </li>
            </ul>
          </Col>
        </Row>

        <div className="liq-footer-bottom">
          <span className="liq-footer-copy">
            © {new Date().getFullYear()} LedgerIQ · Deterministic On-Chain Financial Intelligence
          </span>
          <span className="liq-footer-disclosure liq-mono">
            Read-Only Mainnet · Server-Side Spend Caps · Informational Only — Not Financial Advice
          </span>
        </div>
      </div>
    </footer>
  );
}
