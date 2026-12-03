"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Tooltip, Typography } from "antd";
import { ArrowDown, ArrowUp, ArrowUpRight, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import { apiClient, type AnalystResponse } from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";
import { FormattedBrief } from "./FormattedBrief";

const { Paragraph, Title } = Typography;

const SUGGESTED_PROMPTS = [
  "Compare Uniswap v3 vs Aave v3",
  "How much is gas on Base right now?",
  "Is Tornado Cash sanctioned?",
  "Uniswap v3 30D take rate",
];

const TOOL_LABELS: Record<string, string> = {
  get_protocol_financials: "Protocol Financials",
  inspect_evm_token: "ERC-20 Inspector",
  compare_protocols: "Protocol Comparison",
  screen_wallet_sanctions: "Sanctions Screener",
  detect_wallet_fraud: "Fraud Detector",
  explain_onchain_tx: "Tx Explainer",
  check_live_gas_prices: "Live Gas Checker",
};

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
  totalIntents,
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
                maxWidth: 560,
                marginBottom: 24,
              }}
            >
              Ask about protocol fees, net revenue, live gas prices, or paste any{" "}
              <code>0x…</code> wallet, token, or transaction hash.
            </Paragraph>

            {/* Live Grounded Ask-a-Question Bar */}
            <form
              onSubmit={handleSubmit}
              className="liq-ask-form"
              data-slot="hero-ask-bar"
            >
              <div className="liq-ask-shell">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about Uniswap, gas on Base, sanctions, or paste a 0x hash…"
                  aria-label="Ask a question"
                  className="liq-ask-input"
                  disabled={askMutation.isPending}
                />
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
              <div className="liq-ask-answer" role="region" aria-label="Analyst answer" data-slot="hero-ask-answer">
                <div className="liq-ask-answer-head">
                  <div className="liq-ask-answer-meta">
                    {response.toolsUsed.length > 0 ? (
                      [...new Set(response.toolsUsed)].map((tool) => (
                        <span key={tool} className="liq-ask-tool-pill liq-mono">
                          {TOOL_LABELS[tool] ?? tool}
                        </span>
                      ))
                    ) : (
                      <span className="liq-ask-tool-pill liq-mono">Live Brief</span>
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

                {/* Formatted Readable Answer */}
                <div className="liq-ask-answer-text">
                  <FormattedBrief content={response.answer} />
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
