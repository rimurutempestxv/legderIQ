import { Decimal } from "decimal.js";
import type { NormalizedWashTrading } from "../normalization/service.js";
import { evaluateIndependentCorroboration } from "../evidence-receipts/service.js";

// =============================================================================
// Wash Activity Analysis Module (Module #9)
// =============================================================================
// Combines Telegraph WASH_TRADING_DETECTION_GENERAL intelligence with independent
// market/protocol cross-checks.
//
// CRITICAL INTEGRITY RULE (Section 5E):
// Never automatically label an address or protocol as fraudulent. Present every
// anomaly strictly as a risk indicator with supporting evidence and limitations.

export type WashRiskIndicatorLevel = "LOW" | "MODERATE" | "ELEVATED" | "HIGH" | "UNAVAILABLE";

export interface WashSignalItem {
  category:
    | "TELEGRAPH_PATTERN"
    | "VOLUME_TURNOVER_ANOMALY"
    | "FEE_TO_VOLUME_DISLOCATION"
    | "CORROBORATION_LIMITATION";
  severity: "INFO" | "LOW" | "MODERATE" | "HIGH";
  description: string;
  observedMetric?: string;
  source: string;
}

export interface WashActivityAssessment {
  subject: string;
  verdict: "ORGANIC" | "INCONCLUSIVE" | "LIKELY_WASH_TRADING" | "WASH_TRADING" | "UNAVAILABLE";
  washVolumePct: Decimal | null;
  riskIndicatorLevel: WashRiskIndicatorLevel;
  verificationStatus: "RISK_SIGNAL" | "VERIFIED" | "UNAVAILABLE";
  signals: WashSignalItem[];
  supportingCrossChecks: {
    volumeToMarketCap24hPct: Decimal | null;
    feeToVolume24hBps: Decimal | null;
    independentOperatorCount: number;
    hasIndependentCorroboration: boolean;
  };
  summary: string;
  disclaimer: string;
  limitations: string[];
}

const NON_ACCUSATORY_DISCLAIMER =
  "Activity-integrity findings are analytical risk indicators derived from observable patterns and third-party intelligence. They do not constitute a legal or forensic determination of fraud or market manipulation.";

export function analyzeWashActivity(args: {
  subject: string;
  telegraphWash: {
    normalized: NormalizedWashTrading;
    operatorHost: string;
    minerSlug: string | null;
    receiptHash: string | null;
  } | null;
  additionalTelegraphChecks?: Array<{
    operatorHost: string;
    minerSlug: string | null;
  }>;
  supportingBaseline?: {
    volume24hUsd: Decimal | null;
    marketCapUsd: Decimal | null;
    grossFees24hUsd: Decimal | null;
    volumeSourceHost?: string;
    feesSourceHost?: string;
  };
}): WashActivityAssessment {
  const signals: WashSignalItem[] = [];
  const limitations: string[] = [];

  // 1. Independent supporting ratio checks (100% deterministic decimal.js)
  let volumeToMarketCap24hPct: Decimal | null = null;
  let feeToVolume24hBps: Decimal | null = null;

  const vol = args.supportingBaseline?.volume24hUsd ?? null;
  const mcap = args.supportingBaseline?.marketCapUsd ?? null;
  const fees24h = args.supportingBaseline?.grossFees24hUsd ?? null;

  if (vol && mcap && mcap.gt(0)) {
    volumeToMarketCap24hPct = vol.div(mcap).mul(100);
    if (volumeToMarketCap24hPct.gt(100)) {
      signals.push({
        category: "VOLUME_TURNOVER_ANOMALY",
        severity: "MODERATE",
        description: `24h reported trading volume represents ${volumeToMarketCap24hPct.toFixed(2)}% of market cap, warranting closer inspection for repetitive or automated turnover.`,
        observedMetric: `${volumeToMarketCap24hPct.toFixed(2)}%`,
        source: "CoinGecko Markets API (Independent Baseline)",
      });
    }
  }

  if (fees24h && vol && vol.gt(0)) {
    // Fee-to-volume yield in basis points: (fees24h / vol) * 10,000
    feeToVolume24hBps = fees24h.div(vol).mul(10_000);
    if (feeToVolume24hBps.lt(new Decimal("0.5"))) {
      signals.push({
        category: "FEE_TO_VOLUME_DISLOCATION",
        severity: "LOW",
        description: `Protocol 24h gross fees relative to token 24h trading volume is very low (${feeToVolume24hBps.toFixed(2)} bps), suggesting CEX/off-protocol volume dominates or fee capture is thin.`,
        observedMetric: `${feeToVolume24hBps.toFixed(2)} bps`,
        source: "DefiLlama + CoinGecko Cross-Check",
      });
    }
  }

  // 2. Evaluate operator independence across Telegraph + supporting data
  const corrCandidates = [
    ...(args.telegraphWash
      ? [{ dataSource: "Telegraph:WASH_TRADING_DETECTION_GENERAL", operatorHost: args.telegraphWash.operatorHost }]
      : []),
    ...(args.additionalTelegraphChecks ?? []).map((c) => ({
      dataSource: "Telegraph:WASH_TRADING_DETECTION_GENERAL",
      operatorHost: c.operatorHost,
    })),
    ...(vol ? [{ dataSource: "CoinGecko Markets API", operatorHost: args.supportingBaseline?.volumeSourceHost ?? "api.coingecko.com" }] : []),
    ...(fees24h ? [{ dataSource: "DefiLlama Fees API", operatorHost: args.supportingBaseline?.feesSourceHost ?? "api.llama.fi" }] : []),
  ];
  const corroboration = evaluateIndependentCorroboration(corrCandidates);

  if (corroboration.collapsedSameOperatorCount > 0) {
    limitations.push(
      `${corroboration.collapsedSameOperatorCount} overlapping check(s) originated from the same operator host and were NOT counted as independent corroboration.`,
    );
    signals.push({
      category: "CORROBORATION_LIMITATION",
      severity: "INFO",
      description: "Same-operator responses were deduplicated when assessing corroboration strength.",
      source: "Evidence Corroboration Guard",
    });
  }

  // 3. Handle missing/unavailable Telegraph wash intelligence gracefully
  if (!args.telegraphWash) {
    limitations.push(
      "Telegraph WASH_TRADING_DETECTION_GENERAL intelligence was unavailable for this job; only baseline ratio context is shown.",
    );
    return {
      subject: args.subject,
      verdict: "UNAVAILABLE",
      washVolumePct: null,
      riskIndicatorLevel: "UNAVAILABLE",
      verificationStatus: "UNAVAILABLE",
      signals,
      supportingCrossChecks: {
        volumeToMarketCap24hPct,
        feeToVolume24hBps,
        independentOperatorCount: corroboration.independentOperatorCount,
        hasIndependentCorroboration: corroboration.hasIndependentCorroboration,
      },
      summary:
        "Wash-activity intelligence from Telegraph was unavailable. Independent baseline metrics are preserved without fabricating a wash-trading estimate.",
      disclaimer: NON_ACCUSATORY_DISCLAIMER,
      limitations,
    };
  }

  // 4. Map Telegraph verdict + washVolumePct deterministically to risk indicator level
  const { normalized } = args.telegraphWash;
  for (const sig of normalized.signals) {
    signals.push({
      category: "TELEGRAPH_PATTERN",
      severity:
        normalized.verdict === "wash_trading"
          ? "HIGH"
          : normalized.verdict === "likely_wash_trading"
            ? "MODERATE"
            : "INFO",
      description: sig,
      source: `Telegraph:${args.telegraphWash.minerSlug ?? args.telegraphWash.operatorHost}`,
    });
  }

  const verdictMap: Record<NonNullable<NormalizedWashTrading["verdict"]>, WashActivityAssessment["verdict"]> = {
    organic: "ORGANIC",
    inconclusive: "INCONCLUSIVE",
    likely_wash_trading: "LIKELY_WASH_TRADING",
    wash_trading: "WASH_TRADING",
  };
  const verdict: WashActivityAssessment["verdict"] = normalized.verdict
    ? verdictMap[normalized.verdict]
    : "INCONCLUSIVE";

  const pct = normalized.washVolumePct;
  let riskIndicatorLevel: WashRiskIndicatorLevel = "MODERATE";
  if (verdict === "WASH_TRADING" || (pct && pct.gte(40))) {
    riskIndicatorLevel = "HIGH";
  } else if (verdict === "LIKELY_WASH_TRADING" || (pct && pct.gte(15))) {
    riskIndicatorLevel = "ELEVATED";
  } else if (verdict === "ORGANIC" && (!pct || pct.lt(5))) {
    riskIndicatorLevel = "LOW";
  } else {
    riskIndicatorLevel = "MODERATE";
  }

  const verificationStatus: WashActivityAssessment["verificationStatus"] =
    riskIndicatorLevel === "ELEVATED" || riskIndicatorLevel === "HIGH" ? "RISK_SIGNAL" : "VERIFIED";

  const summary =
    normalized.summary ??
    `Telegraph wash-activity analysis for ${args.subject} returned indicator "${verdict}"${
      pct ? ` with an estimated ${pct.toFixed(2)}% potential wash-volume share` : ""
    } (Risk Indicator: ${riskIndicatorLevel}).`;

  return {
    subject: normalized.subject ?? args.subject,
    verdict,
    washVolumePct: pct,
    riskIndicatorLevel,
    verificationStatus,
    signals,
    supportingCrossChecks: {
      volumeToMarketCap24hPct,
      feeToVolume24hBps,
      independentOperatorCount: corroboration.independentOperatorCount,
      hasIndependentCorroboration: corroboration.hasIndependentCorroboration,
    },
    summary,
    disclaimer: NON_ACCUSATORY_DISCLAIMER,
    limitations,
  };
}
