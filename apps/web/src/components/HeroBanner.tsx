"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Tooltip, Typography } from "antd";
import { ArrowDown, ArrowUp, ArrowUpRight, Sparkles, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import { apiClient, type AnalystResponse } from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";

const { Paragraph, Title } = Typography;

const SUGGESTED_PROMPTS = [
  "Uniswap v3 30D take rate",
  "Aave v3 supply & proxy audit",
  "Compare Uniswap v3 vs Aave v3",
];

export interface HeroBannerProps {
  isDesktop: boolean;
  epochNumber?: number | string;
  epochLoading?: boolean;
  totalIntents: number;
  geminiConfigured?: boolean;
  onExploreOverview: () => void;
  onRunSuggestedAudit?: (slug: string, windowDays?: 7 | 30 | 90) => void;
}

export function HeroBanner({
  isDesktop,
  epochNumber,
  epochLoading = false,
  totalIntents,
  geminiConfigured = false,
  onExploreOverview,
  onRunSuggestedAudit,
}: HeroBannerProps) {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState("");
  const [response, setResponse] = useState<AnalystResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const askMutation = useMutation({
    mutationFn: (q: string) => apiClient.askAnalyst(q),
    onSuccess: (data) => {
      setErrorMsg(null);
      setResponse(data);
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
    onError: (err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : "Failed to query LedgerIQ analyst.");
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
  });

  const submitQuestion = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || askMutation.isPending) return;
    setQuestion(trimmed);
    setErrorMsg(null);
    askMutation.mutate(trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitQuestion(question);
  };

  return (
    <section aria-label="LedgerIQ Hero" data-slot="hero-banner">
      <MagicCard radius={22} gradientSize={360} className="liq-hero-shell">
        <div className="liq-hero-minimal">
          <div className="liq-hero-mesh" aria-hidden="true" />

          <div className="liq-hero-minimal-body">
            <span className="liq-emerald-pill" style={{ marginBottom: 18 }}>
              <span className="liq-emerald-dot" />
              {epochNumber ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Tooltip title="Telegraph Protocol: decentralized marketplace of independent data miners paid per query via Ethereum Sepolia testnet escrow.">
                    <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>TELEGRAPH</span>
                  </Tooltip>
                  <Tooltip title="Epoch: 3-hour scoring cycle during which Telegraph ranks active data miners by accuracy and uptime.">
                    <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                      EPOCH #{epochNumber}
                    </span>
                  </Tooltip>
                  <span aria-hidden="true">·</span>
                  <Tooltip title="Intents: standardized on-chain data queries (e.g., total supply, holder count, wash-activity check) routed to ranked miners.">
                    <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                      {totalIntents} INTENTS
                    </span>
                  </Tooltip>
                </span>
              ) : epochLoading ? (
                <span>SYNCING TELEGRAPH NETWORK…</span>
              ) : (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Tooltip title="Telegraph Protocol: decentralized marketplace of independent data miners paid per query via Ethereum Sepolia testnet escrow.">
                    <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                      TELEGRAPH NETWORK
                    </span>
                  </Tooltip>
                  <span aria-hidden="true">·</span>
                  <Tooltip title="Intents: standardized on-chain data queries routed to scored miners.">
                    <span style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}>
                      {totalIntents} INTENTS
                    </span>
                  </Tooltip>
                </span>
              )}
            </span>

            <Title
              level={1}
              style={{
                margin: "0 0 12px",
                fontSize: isDesktop ? 44 : 28,
                fontWeight: 600,
                lineHeight: 1.1,
                letterSpacing: "-0.038em",
                color: "var(--ink)",
                maxWidth: 680,
              }}
            >
              Verifiable financial audits for on-chain protocols.
            </Title>

            <Paragraph
              style={{
                fontSize: isDesktop ? 15.5 : 14,
                lineHeight: 1.55,
                color: "var(--ink-2)",
                maxWidth: 540,
                marginBottom: 24,
              }}
            >
              Ask about any protocol&apos;s fees, net revenue, take rate, or paste a Mainnet ERC-20{" "}
              <code>0x…</code> address for instant grounded verification.
            </Paragraph>

            {/* Live Grounded Ask-a-Question Bar (Gemini 4 Hydrogen + Deterministic Tools) */}
            <form
              onSubmit={handleSubmit}
              className="liq-ask-form"
              data-slot="hero-ask-bar"
            >
              <div className="liq-ask-shell">
                <Sparkles size={16} className="liq-ask-icon" aria-hidden="true" />
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about Uniswap, Aave, or paste a 0x token address…"
                  aria-label="Ask a question"
                  className="liq-ask-input"
                  disabled={askMutation.isPending}
                />
                <span className="liq-ask-badge liq-mono">
                  {geminiConfigured ? "Gemini 4 · Grounded" : "Live Grounded"}
                </span>
                <IconButton
                  type="submit"
                  variant="accent"
                  size="icon-sm"
                  aria-label="Submit question"
                  loading={askMutation.isPending}
                  disabled={!question.trim()}
                >
                  {!askMutation.isPending && <ArrowUp />}
                </IconButton>
              </div>
            </form>

            {/* Suggested Prompt Chips (1-click live execution) */}
            <div className="liq-ask-chips">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="liq-ask-chip"
                  disabled={askMutation.isPending}
                  onClick={() => submitQuestion(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            {errorMsg && (
              <div className="liq-ask-error" role="alert">
                {errorMsg}
              </div>
            )}

            {/* Grounded Live Answer Card */}
            {response && (
              <div className="liq-ask-answer" role="region" aria-label="Grounded analyst answer" data-slot="hero-ask-answer">
                <div className="liq-ask-answer-head">
                  <div className="liq-ask-answer-meta">
                    <span className="liq-emerald-pill" style={{ padding: "3px 9px", fontSize: 10 }}>
                      <span className="liq-emerald-dot" />
                      <span>
                        {response.mode === "gemini_4_grounded"
                          ? `GEMINI 4 HYDROGEN · GROUNDED`
                          : `LIVE DETERMINISTIC DATA · VERIFIED`}
                      </span>
                    </span>
                    {response.toolsUsed.length > 0 && (
                      <span className="liq-ask-tools liq-mono">
                        {response.toolsUsed.join(" · ")}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="liq-ask-close"
                    aria-label="Close answer"
                    onClick={() => setResponse(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Deterministic Metric Highlights Strip */}
                {response.highlights.length > 0 && (
                  <div className="liq-ask-highlights">
                    {response.highlights.map((h, i) => (
                      <div key={`${h.label}-${i}`} className="liq-ask-hl-card">
                        <span className="liq-ask-hl-label">{h.label}</span>
                        <span className="liq-ask-hl-val liq-mono">{h.value}</span>
                        <div className="liq-ask-hl-foot">
                          <VerificationBadge status={h.verificationStatus} />
                          <span className="liq-ask-hl-src liq-mono">{h.source}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Answer Text */}
                <div className="liq-ask-answer-text">
                  {response.answer.split("\n").filter(Boolean).map((line, idx) => (
                    <p key={idx}>{line}</p>
                  ))}
                </div>

                {/* Citations & 1-Click Audit Action */}
                <div className="liq-ask-answer-foot">
                  <div className="liq-ask-citations liq-mono">
                    {response.citations.slice(0, 3).map((c, idx) => (
                      <span key={idx} className="liq-ask-cite">
                        {c.source} ({c.host})
                      </span>
                    ))}
                  </div>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {response.suggestedAudit?.protocolSlug && onRunSuggestedAudit ? (
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() =>
                          onRunSuggestedAudit(
                            response.suggestedAudit!.protocolSlug!,
                            response.suggestedAudit!.windowDays,
                          )
                        }
                      >
                        <span>{response.suggestedAudit.label}</span>
                        <ArrowUpRight />
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={onExploreOverview}>
                        <span>Explore Overview</span>
                        <ArrowDown />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </MagicCard>
    </section>
  );
}
