"use client";

import { ArrowUpRight, Moon, ShieldCheck, Sun } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";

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
}

export function SiteFooter({ mode, onToggleMode, onNavigate }: SiteFooterProps) {
  return (
    <footer className="liq-footer" data-slot="site-footer">
      <div className="liq-footer-minimal">
        <div className="liq-footer-top-row">
          {/* Brand */}
          <div className="liq-footer-brand">
            <span className="liq-footer-brand-icon">
              <ShieldCheck size={14} />
            </span>
            <span className="liq-footer-brand-name">LedgerIQ</span>
            <span className="liq-footer-sep" aria-hidden="true">·</span>
            <span className="liq-footer-sub">On-Chain Financial Intelligence</span>
          </div>

          {/* Minimal Inline Nav */}
          <nav aria-label="Footer navigation" className="liq-footer-nav">
            <button type="button" className="liq-footer-link" onClick={() => onNavigate("overview")}>
              Overview
            </button>
            <button type="button" className="liq-footer-link" onClick={() => onNavigate("discovery")}>
              Discovery
            </button>
            <button type="button" className="liq-footer-link" onClick={() => onNavigate("telegraph")}>
              Telegraph
            </button>
            <button type="button" className="liq-footer-link" onClick={() => onNavigate("reports")}>
              Reports
            </button>
            <button type="button" className="liq-footer-link" onClick={() => onNavigate("settings")}>
              Settings
            </button>
            <a
              href="https://github.com/rimurutempestxv/veriledger-crypto-intel"
              target="_blank"
              rel="noopener noreferrer"
              className="liq-footer-link"
            >
              <span>GitHub</span>
              <ArrowUpRight size={12} />
            </a>
          </nav>

          {/* Compact Status + Theme Toggle */}
          <div className="liq-footer-right">
            <span className="liq-footer-net liq-mono">
              <span className="liq-emerald-dot" />
              <span>Sepolia · Mainnet RO</span>
            </span>
            <IconButton
              variant="outline"
              size="icon-sm"
              aria-label="Toggle theme"
              onClick={onToggleMode}
            >
              {mode === "light" ? <Moon /> : <Sun />}
            </IconButton>
          </div>
        </div>

        <div className="liq-footer-bottom-minimal">
          <span className="liq-footer-copy">© {new Date().getFullYear()} LedgerIQ</span>
          <span className="liq-footer-disclosure liq-mono">
            Read-Only Mainnet · Informational Only
          </span>
        </div>
      </div>
    </footer>
  );
}
