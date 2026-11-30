"use client";

import { useState, type FormEvent } from "react";
import { Typography } from "antd";
import { ArrowDown, ArrowUp, Sparkles } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { MagicCard } from "@/registry/magicui/magic-card";

const { Paragraph, Title } = Typography;

const SUGGESTED_PROMPTS = [
  "Uniswap v3 30D take rate",
  "Aave v3 supply & proxy audit",
  "Compare protocol net revenue",
];

export interface HeroBannerProps {
  isDesktop: boolean;
  epochNumber?: number | string;
  totalIntents: number;
  onExploreOverview: () => void;
}

export function HeroBanner({
  isDesktop,
  epochNumber,
  totalIntents,
  onExploreOverview,
}: HeroBannerProps) {
  const [question, setQuestion] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    setSubmittedQuery(trimmed);
  };

  return (
    <section aria-label="LedgerIQ Hero" data-slot="hero-banner">
      <MagicCard radius={22} gradientSize={360} className="liq-hero-shell">
        <div className="liq-hero-minimal">
          <div className="liq-hero-mesh" aria-hidden="true" />

          <div className="liq-hero-minimal-body">
            <span className="liq-emerald-pill" style={{ marginBottom: 18 }}>
              <span className="liq-emerald-dot" />
              <span>
                TELEGRAPH EPOCH #{epochNumber ?? "…"} · {totalIntents} INTENTS
              </span>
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
              Auditable financial intelligence for on-chain protocols.
            </Title>

            <Paragraph
              style={{
                fontSize: isDesktop ? 15.5 : 14,
                lineHeight: 1.55,
                color: "var(--ink-2)",
                maxWidth: 520,
                marginBottom: 26,
              }}
            >
              Ask a question about protocol fees, revenue, or token supply — or explore live
              verified audits in Overview below.
            </Paragraph>

            {/* Minimal Ask-a-Question Bar (Gemini Integration Ready) */}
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
                  onChange={(e) => {
                    setQuestion(e.target.value);
                    if (submittedQuery) setSubmittedQuery(null);
                  }}
                  placeholder="Ask a question about any protocol…"
                  aria-label="Ask a question"
                  className="liq-ask-input"
                />
                <span className="liq-ask-badge liq-mono">Gemini · Soon</span>
                <IconButton
                  type="submit"
                  variant="accent"
                  size="icon-sm"
                  aria-label="Submit question"
                  disabled={!question.trim()}
                >
                  <ArrowUp />
                </IconButton>
              </div>
            </form>

            {/* Quiet Suggested Prompt Chips */}
            <div className="liq-ask-chips">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="liq-ask-chip"
                  onClick={() => {
                    setQuestion(prompt);
                    setSubmittedQuery(null);
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Honest placeholder response until Gemini backend is wired */}
            {submittedQuery && (
              <div className="liq-ask-notice" role="status" data-slot="hero-ask-notice">
                <span>
                  Gemini AI Q&amp;A is coming soon for{" "}
                  <strong>&ldquo;{submittedQuery}&rdquo;</strong>. Run a live deterministic audit
                  below in the meantime.
                </span>
                <button
                  type="button"
                  className="liq-ask-jump"
                  onClick={onExploreOverview}
                >
                  <span>Overview</span>
                  <ArrowDown size={13} />
                </button>
              </div>
            )}
          </div>
        </div>
      </MagicCard>
    </section>
  );
}
