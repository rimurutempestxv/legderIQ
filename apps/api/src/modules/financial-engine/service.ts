import { Decimal } from "decimal.js";
import { METRIC_ACCOUNTING_SPECS, type VerificationStatus } from "@crypto-intel/shared";
import type { DailySeriesPoint, DefiLlamaProtocolFinancials } from "../onchain-baseline/defillama.js";
import type { TokenSupplyReconciliation } from "../normalization/service.js";
import type { WashActivityAssessment } from "../wash-activity/service.js";

// =============================================================================
// Deterministic Financial Calculation Engine (Module #8)
// =============================================================================
// Strict Section 11 standards:
//  - 100% deterministic decimal.js arithmetic (zero native JS float math)
//  - Missing inputs remain `null` with status `UNAVAILABLE` (never coerced to 0)
//  - Never conflates Gross Protocol Fees, Net Protocol Revenue, and Token-Holder Revenue
//  - Never combines incompatible time windows or currencies

export type MetricWindowType = "DAILY_24H" | "WEEKLY_7D" | "MONTHLY_30D" | "ALL_TIME" | "POINT_IN_TIME";

export interface ComputedFinancialMetric {
  metricKey: string;
  metricLabel: string;
  value: Decimal | null;
  unit: string;
  currency: string | null;
  windowType: MetricWindowType;
  windowStart: string | null;
  windowEnd: string | null;
  verificationStatus: VerificationStatus;
  sourceClassification: "ONCHAIN_VIEM" | "TELEGRAPH" | "DEFILLAMA" | "COINGECKO" | "DERIVED" | "UNAVAILABLE";
  definition: string;
  formula: string;
  assumptions: string | null;
  limitations: string | null;
  rawInputs: Record<string, string | null>;
}

export interface AggregatedPeriodRow {
  periodKey: string; // YYYY-MM-DD (daily), YYYY-MM-DD (week start UTC), or YYYY-MM (monthly)
  grossFeesUsd: string | null;
  netRevenueUsd: string | null;
  supplySidePayoutsUsd: string | null;
}

export interface PayingAddressObservation {
  count: Decimal;
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED";
  dataSource: string;
  limitations?: string;
}

export interface TokenIncomeStatementInput {
  protocolName: string;
  tokenSymbol: string;
  selectedWindowDays: 7 | 30 | 90;
  defillama: DefiLlamaProtocolFinancials | null;
  supply: TokenSupplyReconciliation;
  washActivity: WashActivityAssessment;
  payingAddresses?: PayingAddressObservation | null;
  telegraphTokenHolderCount?: {
    count: Decimal;
    minerSlug: string | null;
    observedAt: string;
  } | null;
  spotPriceUsd?: {
    value: Decimal;
    source: "Telegraph:CRYPTO_PRICE_USD" | "CoinGecko Markets API";
    verificationStatus: "VERIFIED" | "REPORTED";
  } | null;
  marketValuation?: {
    marketCapUsd: Decimal | null;
    fdvUsd: Decimal | null;
    priceUsd: Decimal | null;
    sourceName: string;
  } | null;
  evidenceFreshnessRatio?: Decimal; // 0..1 deterministic ratio of non-stale observations
  independentCorroboratedMetricRatio?: Decimal; // 0..1 deterministic ratio of >=2-operator corroborated metrics
}

export interface TokenIncomeStatementResult {
  protocolName: string;
  tokenSymbol: string;
  selectedWindowDays: number;
  computedAt: string;
  metrics: ComputedFinancialMetric[];
  series: {
    daily: AggregatedPeriodRow[];
    weekly: AggregatedPeriodRow[];
    monthly: AggregatedPeriodRow[];
  };
  accountingDisclosures: string[];
}

function sumTailWindow(points: DailySeriesPoint[], count: number, offsetFromEnd = 0): {
  sum: Decimal;
  start: string;
  end: string;
} | null {
  const endIdx = points.length - offsetFromEnd;
  const startIdx = endIdx - count;
  if (startIdx < 0 || endIdx <= startIdx) return null;
  let sum = new Decimal(0);
  for (let i = startIdx; i < endIdx; i++) {
    const pt = points[i];
    if (!pt) return null;
    sum = sum.plus(pt.amountUsd);
  }
  return {
    sum,
    start: `${points[startIdx]!.dateUtc}T00:00:00.000Z`,
    end: `${points[endIdx - 1]!.dateUtc}T23:59:59.999Z`,
  };
}

/**
 * Deterministic percentage growth: ((current - previous) / previous) * 100.
 * Returns null (UNAVAILABLE) if either window is missing or previous <= 0.
 */
export function computeGrowthPct(current: Decimal | null, previous: Decimal | null): Decimal | null {
  if (!current || !previous || previous.lte(0)) return null;
  return current.minus(previous).div(previous).mul(100);
}

/**
 * Aggregates aligned UTC daily gross fees & net revenue points into daily, weekly (7-day UTC Monday start),
 * and monthly (YYYY-MM UTC) series using pure decimal.js arithmetic.
 */
export function buildTimeSeries(
  feePoints: DailySeriesPoint[],
  revPoints: DailySeriesPoint[],
): {
  daily: AggregatedPeriodRow[];
  weekly: AggregatedPeriodRow[];
  monthly: AggregatedPeriodRow[];
} {
  const feeByDate = new Map(feePoints.map((p) => [p.dateUtc, p.amountUsd]));
  const revByDate = new Map(revPoints.map((p) => [p.dateUtc, p.amountUsd]));
  const allDates = [...new Set([...feeByDate.keys(), ...revByDate.keys()])].sort();

  const daily: AggregatedPeriodRow[] = allDates.slice(-90).map((date) => {
    const f = feeByDate.get(date) ?? null;
    const r = revByDate.get(date) ?? null;
    const supplySide = f && r ? Decimal.max(new Decimal(0), f.minus(r)) : null;
    return {
      periodKey: date,
      grossFeesUsd: f ? f.toFixed(2) : null,
      netRevenueUsd: r ? r.toFixed(2) : null,
      supplySidePayoutsUsd: supplySide ? supplySide.toFixed(2) : null,
    };
  });

  const bucketAggregate = (
    dates: string[],
    keyFn: (dateUtc: string) => string,
    limit: number,
  ): AggregatedPeriodRow[] => {
    const map = new Map<string, { fees: Decimal | null; rev: Decimal | null }>();
    for (const date of dates) {
      const key = keyFn(date);
      const cur = map.get(key) ?? { fees: null, rev: null };
      const f = feeByDate.get(date);
      const r = revByDate.get(date);
      if (f) cur.fees = (cur.fees ?? new Decimal(0)).plus(f);
      if (r) cur.rev = (cur.rev ?? new Decimal(0)).plus(r);
      map.set(key, cur);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-limit)
      .map(([periodKey, agg]) => ({
        periodKey,
        grossFeesUsd: agg.fees ? agg.fees.toFixed(2) : null,
        netRevenueUsd: agg.rev ? agg.rev.toFixed(2) : null,
        supplySidePayoutsUsd:
          agg.fees && agg.rev ? Decimal.max(new Decimal(0), agg.fees.minus(agg.rev)).toFixed(2) : null,
      }));
  };

  const utcWeekStart = (dateUtc: string): string => {
    const d = new Date(`${dateUtc}T00:00:00.000Z`);
    const day = d.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = (day + 6) % 7;
    d.setUTCDate(d.getUTCDate() - diffToMon);
    return d.toISOString().slice(0, 10);
  };

  const weekly = bucketAggregate(allDates.slice(-180), utcWeekStart, 16);
  const monthly = bucketAggregate(allDates.slice(-400), (d) => d.slice(0, 7), 12);

  return { daily, weekly, monthly };
}

/**
 * Computes the complete deterministic Token Income Statement.
 */
export function computeTokenIncomeStatement(input: TokenIncomeStatementInput): TokenIncomeStatementResult {
  const computedAt = new Date().toISOString();
  const metrics: ComputedFinancialMetric[] = [];
  const disclosures: string[] = [
    "Gross Protocol Fees represent total fees paid by end-users before supply-side payouts (LP fees / lender interest).",
    "Net Protocol Revenue reflects only the portion retained by the protocol treasury/collector when explicitly reported; token-holder distributions (buybacks/staking) are NOT assumed equal to protocol revenue.",
    "All monetary calculations are executed deterministically in decimal.js; unavailable inputs are explicitly marked UNAVAILABLE and never coerced to zero.",
  ];

  const feePoints = input.defillama?.grossFees?.dailyPoints ?? [];
  const revPoints = input.defillama?.protocolRevenue?.dailyPoints ?? [];

  // --- 1. Gross Protocol Fees (24H, 7D, 30D) ---
  const gross24h = input.defillama?.grossFees?.total24h ?? null;
  const gross7d = input.defillama?.grossFees?.total7d ?? sumTailWindow(feePoints, 7)?.sum ?? null;
  const gross30dWindow = sumTailWindow(feePoints, 30);
  const gross30d = input.defillama?.grossFees?.total30d ?? gross30dWindow?.sum ?? null;

  metrics.push({
    metricKey: "gross_protocol_fees_24h",
    metricLabel: "Gross Protocol Fees (24H)",
    value: gross24h,
    unit: "USD",
    currency: "USD",
    windowType: "DAILY_24H",
    windowStart: null,
    windowEnd: input.defillama?.fetchedAt ?? null,
    verificationStatus: gross24h ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: gross24h ? "DEFILLAMA" : "UNAVAILABLE",
    definition: "Total user-paid fees over the trailing 24-hour UTC window prior to supply-side deductions.",
    formula: "defillama.dailyFees.total24h",
    assumptions: "USD conversion performed by DefiLlama protocol adapter at daily close.",
    limitations: gross24h
      ? "Externally reported baseline (REPORTED); includes supply-side LP/lender payouts."
      : "DefiLlama dailyFees unavailable for this protocol.",
    rawInputs: { total24h: gross24h?.toFixed(6) ?? null },
  });

  metrics.push({
    metricKey: "gross_protocol_fees_7d",
    metricLabel: "Gross Protocol Fees (7D)",
    value: gross7d,
    unit: "USD",
    currency: "USD",
    windowType: "WEEKLY_7D",
    windowStart: sumTailWindow(feePoints, 7)?.start ?? null,
    windowEnd: sumTailWindow(feePoints, 7)?.end ?? null,
    verificationStatus: gross7d ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: gross7d ? "DEFILLAMA" : "UNAVAILABLE",
    definition: "Total user-paid fees over the trailing 7-day UTC window prior to supply-side deductions.",
    formula: "SUM(daily_gross_fees_usd[t]) for trailing 7 UTC days",
    assumptions: null,
    limitations: gross7d ? "Externally reported baseline (REPORTED)." : "7-day fee history unavailable.",
    rawInputs: { total7d: gross7d?.toFixed(6) ?? null },
  });

  const gross30Spec = METRIC_ACCOUNTING_SPECS.gross_protocol_fees_30d!;
  metrics.push({
    metricKey: "gross_protocol_fees_30d",
    metricLabel: gross30Spec.label,
    value: gross30d,
    unit: gross30Spec.unit,
    currency: gross30Spec.currency,
    windowType: "MONTHLY_30D",
    windowStart: gross30dWindow?.start ?? null,
    windowEnd: gross30dWindow?.end ?? null,
    verificationStatus: gross30d ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: gross30d ? "DEFILLAMA" : "UNAVAILABLE",
    definition: gross30Spec.definition,
    formula: gross30Spec.formula,
    assumptions: "Aggregated in USD over trailing 30 UTC days.",
    limitations: gross30d
      ? gross30Spec.accountingNotes
      : "30-day gross protocol fee data unavailable from DefiLlama.",
    rawInputs: { total30d: gross30d?.toFixed(6) ?? null },
  });

  // --- 2. Net Protocol Revenue (24H, 7D, 30D) — ONLY when deductions/revenue series exists ---
  const net24h = input.defillama?.protocolRevenue?.total24h ?? null;
  const net7dWindow = sumTailWindow(revPoints, 7);
  const net7d = input.defillama?.protocolRevenue?.total7d ?? net7dWindow?.sum ?? null;
  const net30dWindow = sumTailWindow(revPoints, 30);
  const net30d = input.defillama?.protocolRevenue?.total30d ?? net30dWindow?.sum ?? null;

  if (!net30d) {
    disclosures.push(
      "Net Protocol Revenue (30D) is marked UNAVAILABLE because explicit supply-side deduction / protocol revenue data was not provided. Net revenue is never fabricated from gross fees.",
    );
  }

  const net30Spec = METRIC_ACCOUNTING_SPECS.net_protocol_revenue_30d!;
  metrics.push({
    metricKey: "net_protocol_revenue_24h",
    metricLabel: "Net Protocol Revenue (24H)",
    value: net24h,
    unit: "USD",
    currency: "USD",
    windowType: "DAILY_24H",
    windowStart: null,
    windowEnd: input.defillama?.fetchedAt ?? null,
    verificationStatus: net24h ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: net24h ? "DEFILLAMA" : "UNAVAILABLE",
    definition: "Protocol-retained revenue over trailing 24H after supply-side deductions.",
    formula: "defillama.dailyRevenue.total24h",
    assumptions: "Excludes supply-side payouts; does not imply token-holder distribution.",
    limitations: net24h
      ? "Externally reported baseline (REPORTED)."
      : "Supply-side deductions/protocol revenue unavailable; not fabricated.",
    rawInputs: { net24h: net24h?.toFixed(6) ?? null },
  });

  metrics.push({
    metricKey: "net_protocol_revenue_7d",
    metricLabel: "Net Protocol Revenue (7D)",
    value: net7d,
    unit: "USD",
    currency: "USD",
    windowType: "WEEKLY_7D",
    windowStart: net7dWindow?.start ?? null,
    windowEnd: net7dWindow?.end ?? null,
    verificationStatus: net7d ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: net7d ? "DEFILLAMA" : "UNAVAILABLE",
    definition: "Protocol-retained revenue over trailing 7D UTC window.",
    formula: "SUM(daily_protocol_revenue_usd[t]) for trailing 7 UTC days",
    assumptions: null,
    limitations: net7d ? "Externally reported baseline (REPORTED)." : "7-day net revenue data unavailable.",
    rawInputs: { net7d: net7d?.toFixed(6) ?? null },
  });

  metrics.push({
    metricKey: "net_protocol_revenue_30d",
    metricLabel: net30Spec.label,
    value: net30d,
    unit: net30Spec.unit,
    currency: net30Spec.currency,
    windowType: "MONTHLY_30D",
    windowStart: net30dWindow?.start ?? null,
    windowEnd: net30dWindow?.end ?? null,
    verificationStatus: net30d ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: net30d ? "DEFILLAMA" : "UNAVAILABLE",
    definition: net30Spec.definition,
    formula: net30Spec.formula,
    assumptions: "Only populated when explicit protocol revenue deductions exist.",
    limitations: net30d
      ? net30Spec.accountingNotes
      : "Explicit supply-side deductions/revenue series unavailable; marked UNAVAILABLE rather than inventing net revenue.",
    rawInputs: { net30d: net30d?.toFixed(6) ?? null },
  });

  // --- 3. Protocol Take Rate (30D) ---
  const takeRateSpec = METRIC_ACCOUNTING_SPECS.protocol_take_rate_pct!;
  const takeRatePct =
    net30d && gross30d && gross30d.gt(0) ? net30d.div(gross30d).mul(100) : null;
  metrics.push({
    metricKey: "protocol_take_rate_pct",
    metricLabel: takeRateSpec.label,
    value: takeRatePct,
    unit: takeRateSpec.unit,
    currency: null,
    windowType: "MONTHLY_30D",
    windowStart: gross30dWindow?.start ?? null,
    windowEnd: gross30dWindow?.end ?? null,
    verificationStatus: takeRatePct ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: takeRatePct ? "DERIVED" : "UNAVAILABLE",
    definition: takeRateSpec.definition,
    formula: takeRateSpec.formula,
    assumptions: "Derived deterministically from identical 30-day UTC gross fees and net protocol revenue windows.",
    limitations: takeRatePct
      ? "Derived from REPORTED DefiLlama inputs."
      : "Unavailable because either net protocol revenue is unavailable or gross fees are zero.",
    rawInputs: {
      net_protocol_revenue_30d: net30d?.toFixed(6) ?? null,
      gross_protocol_fees_30d: gross30d?.toFixed(6) ?? null,
    },
  });

  // --- 4. Revenue Growth (7D vs prior 7D, and 30D vs prior 30D) ---
  const revLast7 = sumTailWindow(revPoints, 7, 0);
  const revPrev7 = sumTailWindow(revPoints, 7, 7);
  const growth7d = computeGrowthPct(revLast7?.sum ?? null, revPrev7?.sum ?? null);
  const g7Spec = METRIC_ACCOUNTING_SPECS.revenue_growth_7d_pct!;

  metrics.push({
    metricKey: "revenue_growth_7d_pct",
    metricLabel: g7Spec.label,
    value: growth7d,
    unit: g7Spec.unit,
    currency: null,
    windowType: "WEEKLY_7D",
    windowStart: revLast7?.start ?? null,
    windowEnd: revLast7?.end ?? null,
    verificationStatus: growth7d ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: growth7d ? "DERIVED" : "UNAVAILABLE",
    definition: g7Spec.definition,
    formula: g7Spec.formula,
    assumptions: "Compares two contiguous, non-overlapping 7-day UTC windows.",
    limitations: growth7d
      ? "Derived from REPORTED daily protocol revenue series."
      : "Unavailable due to fewer than 14 daily observations or zero prior 7-day base.",
    rawInputs: {
      rev_last_7d: revLast7?.sum.toFixed(6) ?? null,
      rev_prev_7d: revPrev7?.sum.toFixed(6) ?? null,
    },
  });

  const revLast30 = sumTailWindow(revPoints, 30, 0);
  const revPrev30 = sumTailWindow(revPoints, 30, 30);
  const growth30d = computeGrowthPct(revLast30?.sum ?? null, revPrev30?.sum ?? null);
  const g30Spec = METRIC_ACCOUNTING_SPECS.revenue_growth_30d_pct!;

  metrics.push({
    metricKey: "revenue_growth_30d_pct",
    metricLabel: g30Spec.label,
    value: growth30d,
    unit: g30Spec.unit,
    currency: null,
    windowType: "MONTHLY_30D",
    windowStart: revLast30?.start ?? null,
    windowEnd: revLast30?.end ?? null,
    verificationStatus: growth30d ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: growth30d ? "DERIVED" : "UNAVAILABLE",
    definition: g30Spec.definition,
    formula: g30Spec.formula,
    assumptions: "Compares two contiguous, non-overlapping 30-day UTC windows.",
    limitations: growth30d
      ? "Derived from REPORTED daily protocol revenue series."
      : "Unavailable due to fewer than 60 daily observations or zero prior 30-day base.",
    rawInputs: {
      rev_last_30d: revLast30?.sum.toFixed(6) ?? null,
      rev_prev_30d: revPrev30?.sum.toFixed(6) ?? null,
    },
  });

  // --- 5. Active Paying Addresses & Revenue per Paying Address ---
  const payerSpec = METRIC_ACCOUNTING_SPECS.active_paying_addresses!;
  const payerObs = input.payingAddresses ?? null;
  metrics.push({
    metricKey: "active_paying_addresses",
    metricLabel: payerSpec.label,
    value: payerObs ? payerObs.count : null,
    unit: payerSpec.unit,
    currency: null,
    windowType: payerObs?.windowDays === 7 ? "WEEKLY_7D" : payerObs?.windowDays === 30 ? "MONTHLY_30D" : "POINT_IN_TIME",
    windowStart: payerObs?.windowStart ?? null,
    windowEnd: payerObs?.windowEnd ?? null,
    verificationStatus: payerObs ? payerObs.verificationStatus : "UNAVAILABLE",
    sourceClassification: payerObs ? "ONCHAIN_VIEM" : "UNAVAILABLE",
    definition: payerSpec.definition,
    formula: payerSpec.formula,
    assumptions: payerObs ? `Observed over ${payerObs.windowDays}-day UTC window.` : null,
    limitations: payerObs
      ? (payerObs.limitations ?? null)
      : "Direct fee-paying address indexing was not available for the full window; marked UNAVAILABLE rather than substituting token holders or fabricating a count.",
    rawInputs: {
      active_paying_addresses: payerObs?.count.toFixed(0) ?? null,
      window_days: payerObs ? String(payerObs.windowDays) : null,
    },
  });

  // Separate optional metric for Telegraph TOKEN_HOLDER_COUNT_GENERAL (never conflated with paying addresses!)
  if (input.telegraphTokenHolderCount) {
    metrics.push({
      metricKey: "token_holder_count",
      metricLabel: "Distinct Token Holders (Telegraph)",
      value: input.telegraphTokenHolderCount.count,
      unit: "ADDRESSES",
      currency: null,
      windowType: "POINT_IN_TIME",
      windowStart: null,
      windowEnd: input.telegraphTokenHolderCount.observedAt,
      verificationStatus: "VERIFIED",
      sourceClassification: "TELEGRAPH",
      definition: "Distinct on-chain addresses holding a non-zero balance of the protocol governance token.",
      formula: "telegraph.TOKEN_HOLDER_COUNT_GENERAL.holders_count",
      assumptions: null,
      limitations: "Token holders are NOT equivalent to active fee-paying protocol users; reported separately for transparency.",
      rawInputs: { holders_count: input.telegraphTokenHolderCount.count.toFixed(0) },
    });
  }

  // Revenue per paying address — ONLY computed when window matches net revenue window!
  const rppaSpec = METRIC_ACCOUNTING_SPECS.revenue_per_paying_address!;
  let revenuePerPayer: Decimal | null = null;
  let rppaWindowRevenue: Decimal | null = null;
  if (payerObs && payerObs.count.gt(0)) {
    if (payerObs.windowDays === 30 && net30d) {
      rppaWindowRevenue = net30d;
      revenuePerPayer = net30d.div(payerObs.count);
    } else if (payerObs.windowDays === 7 && net7d) {
      rppaWindowRevenue = net7d;
      revenuePerPayer = net7d.div(payerObs.count);
    }
  }

  metrics.push({
    metricKey: "revenue_per_paying_address",
    metricLabel: rppaSpec.label,
    value: revenuePerPayer,
    unit: rppaSpec.unit,
    currency: rppaSpec.currency,
    windowType: payerObs?.windowDays === 7 ? "WEEKLY_7D" : "MONTHLY_30D",
    windowStart: payerObs?.windowStart ?? null,
    windowEnd: payerObs?.windowEnd ?? null,
    verificationStatus: revenuePerPayer ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: revenuePerPayer ? "DERIVED" : "UNAVAILABLE",
    definition: rppaSpec.definition,
    formula: rppaSpec.formula,
    assumptions: revenuePerPayer
      ? `Both numerator and denominator strictly aligned to ${payerObs!.windowDays}-day UTC window.`
      : null,
    limitations: revenuePerPayer
      ? "Derived ratio combining protocol revenue and active paying addresses."
      : "Marked UNAVAILABLE because active paying addresses or matching-window net revenue is unavailable.",
    rawInputs: {
      net_revenue_window: rppaWindowRevenue?.toFixed(6) ?? null,
      active_paying_addresses: payerObs?.count.toFixed(0) ?? null,
    },
  });

  // --- 6. Token Total Supply & Circulating Supply ---
  const supplySpec = METRIC_ACCOUNTING_SPECS.token_total_supply!;
  const hasSupplyContradiction = input.supply.discrepancies.some((d) => d.severity === "CONTRADICTION");
  metrics.push({
    metricKey: "token_total_supply",
    metricLabel: supplySpec.label,
    value: input.supply.authoritativeTotalSupply,
    unit: supplySpec.unit,
    currency: null,
    windowType: "POINT_IN_TIME",
    windowStart: null,
    windowEnd: computedAt,
    verificationStatus: input.supply.verificationStatus,
    sourceClassification:
      input.supply.authoritativeSource === "Mainnet RPC:viem"
        ? "ONCHAIN_VIEM"
        : input.supply.authoritativeSource.startsWith("Telegraph")
          ? "TELEGRAPH"
          : input.supply.authoritativeSource === "CoinGecko"
            ? "COINGECKO"
            : "UNAVAILABLE",
    definition: supplySpec.definition,
    formula: supplySpec.formula,
    assumptions: input.supply.decimals !== null ? `Scaled by on-chain ERC-20 decimals() = ${input.supply.decimals}.` : null,
    limitations: hasSupplyContradiction
      ? `Discrepancy detected across sources: ${input.supply.discrepancies.filter((d) => d.severity === "CONTRADICTION").map((d) => d.explanation).join(" ")}`
      : (input.supply.limitations[0] ?? null),
    rawInputs: {
      authoritative_supply: input.supply.authoritativeTotalSupply?.toFixed(6) ?? null,
      decimals: input.supply.decimals !== null ? String(input.supply.decimals) : null,
      is_proxy: String(input.supply.isProxy),
    },
  });

  const circSpec = METRIC_ACCOUNTING_SPECS.token_circulating_supply!;
  metrics.push({
    metricKey: "token_circulating_supply",
    metricLabel: circSpec.label,
    value: input.supply.circulatingSupply,
    unit: circSpec.unit,
    currency: null,
    windowType: "POINT_IN_TIME",
    windowStart: null,
    windowEnd: computedAt,
    verificationStatus: input.supply.circulatingSupply ? "REPORTED" : "UNAVAILABLE",
    sourceClassification: input.supply.circulatingSupply ? "COINGECKO" : "UNAVAILABLE",
    definition: circSpec.definition,
    formula: circSpec.formula,
    assumptions: null,
    limitations: input.supply.circulatingSupply
      ? "Externally reported by CoinGecko (REPORTED); not independently verified from vesting contracts."
      : "No defensible circulating supply source available.",
    rawInputs: {
      circulating_supply: input.supply.circulatingSupply?.toFixed(6) ?? null,
      circulating_ratio_pct: input.supply.circulatingSupplyRatioPct?.toFixed(4) ?? null,
    },
  });

  // --- 7. Potential Wash Activity Share ---
  const washSpec = METRIC_ACCOUNTING_SPECS.wash_activity_share_pct!;
  metrics.push({
    metricKey: "wash_activity_share_pct",
    metricLabel: washSpec.label,
    value: input.washActivity.washVolumePct,
    unit: washSpec.unit,
    currency: null,
    windowType: "POINT_IN_TIME",
    windowStart: null,
    windowEnd: computedAt,
    verificationStatus: input.washActivity.verificationStatus,
    sourceClassification: input.washActivity.washVolumePct !== null ? "TELEGRAPH" : "UNAVAILABLE",
    definition: washSpec.definition,
    formula: washSpec.formula,
    assumptions: null,
    limitations:
      input.washActivity.limitations.join(" ") || washSpec.accountingNotes,
    rawInputs: {
      wash_volume_pct: input.washActivity.washVolumePct?.toFixed(6) ?? null,
      verdict: input.washActivity.verdict,
      risk_indicator_level: input.washActivity.riskIndicatorLevel,
    },
  });

  // --- 7b. Deterministic Annualized Run-Rates & Valuation Multiples ---
  const annualizer = new Decimal(365).div(30);
  const annFeeSpec = METRIC_ACCOUNTING_SPECS.annualized_fee_run_rate!;
  const annualizedFees = gross30d && gross30d.gt(0) ? gross30d.mul(annualizer) : null;

  metrics.push({
    metricKey: "annualized_fee_run_rate",
    metricLabel: annFeeSpec.label,
    value: annualizedFees,
    unit: annFeeSpec.unit,
    currency: annFeeSpec.currency,
    windowType: "MONTHLY_30D",
    windowStart: gross30dWindow?.start ?? null,
    windowEnd: gross30dWindow?.end ?? null,
    verificationStatus: annualizedFees ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: annualizedFees ? "DERIVED" : "UNAVAILABLE",
    definition: annFeeSpec.definition,
    formula: annFeeSpec.formula,
    assumptions: "Linear 365/30 annualization of trailing 30D UTC gross protocol fees.",
    limitations: annualizedFees
      ? annFeeSpec.accountingNotes
      : "Unavailable because trailing 30D gross protocol fees are unavailable or zero.",
    rawInputs: {
      gross_protocol_fees_30d: gross30d?.toFixed(6) ?? null,
      annualization_factor: "365/30",
    },
  });

  const annRevSpec = METRIC_ACCOUNTING_SPECS.annualized_revenue_run_rate!;
  const annualizedRevenue = net30d && net30d.gt(0) ? net30d.mul(annualizer) : null;

  metrics.push({
    metricKey: "annualized_revenue_run_rate",
    metricLabel: annRevSpec.label,
    value: annualizedRevenue,
    unit: annRevSpec.unit,
    currency: annRevSpec.currency,
    windowType: "MONTHLY_30D",
    windowStart: net30dWindow?.start ?? null,
    windowEnd: net30dWindow?.end ?? null,
    verificationStatus: annualizedRevenue ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: annualizedRevenue ? "DERIVED" : "UNAVAILABLE",
    definition: annRevSpec.definition,
    formula: annRevSpec.formula,
    assumptions: "Linear 365/30 annualization of trailing 30D UTC net protocol revenue.",
    limitations: annualizedRevenue
      ? annRevSpec.accountingNotes
      : "Unavailable because trailing 30D net protocol revenue is unavailable or zero.",
    rawInputs: {
      net_protocol_revenue_30d: net30d?.toFixed(6) ?? null,
      annualization_factor: "365/30",
    },
  });

  const spotPrice = input.spotPriceUsd?.value ?? input.marketValuation?.priceUsd ?? null;
  const resolvedMarketCap =
    input.marketValuation?.marketCapUsd && input.marketValuation.marketCapUsd.gt(0)
      ? input.marketValuation.marketCapUsd
      : spotPrice && input.supply.circulatingSupply && spotPrice.gt(0) && input.supply.circulatingSupply.gt(0)
        ? spotPrice.mul(input.supply.circulatingSupply)
        : null;

  const hasAuthoritativeFdv = Boolean(
    spotPrice && spotPrice.gt(0) && input.supply.authoritativeTotalSupply && input.supply.authoritativeTotalSupply.gt(0),
  );
  const resolvedFdv = hasAuthoritativeFdv
    ? spotPrice!.mul(input.supply.authoritativeTotalSupply!)
    : input.marketValuation?.fdvUsd && input.marketValuation.fdvUsd.gt(0)
      ? input.marketValuation.fdvUsd
      : null;

  const pfSpec = METRIC_ACCOUNTING_SPECS.price_to_fees_ratio!;
  const pfRatio =
    resolvedMarketCap && annualizedFees && annualizedFees.gt(0)
      ? resolvedMarketCap.div(annualizedFees)
      : null;

  metrics.push({
    metricKey: "price_to_fees_ratio",
    metricLabel: pfSpec.label,
    value: pfRatio,
    unit: pfSpec.unit,
    currency: null,
    windowType: "MONTHLY_30D",
    windowStart: gross30dWindow?.start ?? null,
    windowEnd: gross30dWindow?.end ?? null,
    verificationStatus: pfRatio ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: pfRatio ? "DERIVED" : "UNAVAILABLE",
    definition: pfSpec.definition,
    formula: pfSpec.formula,
    assumptions: pfRatio
      ? "Uses circulating market cap (CoinGecko) divided by trailing-30D annualized gross protocol fees."
      : null,
    limitations: pfRatio
      ? pfSpec.accountingNotes
      : "Unavailable because circulating market cap or annualized fee run-rate is missing/zero.",
    rawInputs: {
      market_cap_usd: resolvedMarketCap?.toFixed(2) ?? null,
      annualized_fee_run_rate: annualizedFees?.toFixed(2) ?? null,
    },
  });

  const psSpec = METRIC_ACCOUNTING_SPECS.price_to_sales_ratio!;
  const psRatio =
    resolvedMarketCap && annualizedRevenue && annualizedRevenue.gt(0)
      ? resolvedMarketCap.div(annualizedRevenue)
      : null;

  metrics.push({
    metricKey: "price_to_sales_ratio",
    metricLabel: psSpec.label,
    value: psRatio,
    unit: psSpec.unit,
    currency: null,
    windowType: "MONTHLY_30D",
    windowStart: net30dWindow?.start ?? null,
    windowEnd: net30dWindow?.end ?? null,
    verificationStatus: psRatio ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: psRatio ? "DERIVED" : "UNAVAILABLE",
    definition: psSpec.definition,
    formula: psSpec.formula,
    assumptions: psRatio
      ? "Uses circulating market cap (CoinGecko) divided by trailing-30D annualized net protocol revenue."
      : null,
    limitations: psRatio
      ? psSpec.accountingNotes
      : "Unavailable because circulating market cap or annualized net protocol revenue is missing/zero.",
    rawInputs: {
      market_cap_usd: resolvedMarketCap?.toFixed(2) ?? null,
      annualized_revenue_run_rate: annualizedRevenue?.toFixed(2) ?? null,
    },
  });

  const fdvRevSpec = METRIC_ACCOUNTING_SPECS.fdv_to_revenue_ratio!;
  const fdvToRevenue =
    resolvedFdv && annualizedRevenue && annualizedRevenue.gt(0)
      ? resolvedFdv.div(annualizedRevenue)
      : null;

  metrics.push({
    metricKey: "fdv_to_revenue_ratio",
    metricLabel: fdvRevSpec.label,
    value: fdvToRevenue,
    unit: fdvRevSpec.unit,
    currency: null,
    windowType: "MONTHLY_30D",
    windowStart: net30dWindow?.start ?? null,
    windowEnd: net30dWindow?.end ?? null,
    verificationStatus: fdvToRevenue ? "ESTIMATED" : "UNAVAILABLE",
    sourceClassification: fdvToRevenue ? "DERIVED" : "UNAVAILABLE",
    definition: fdvRevSpec.definition,
    formula: fdvRevSpec.formula,
    assumptions: fdvToRevenue
      ? hasAuthoritativeFdv
        ? `FDV derived from authoritative ${input.supply.authoritativeSource} total supply × spot price ($${spotPrice!.toFixed(4)}).`
        : "FDV sourced from CoinGecko Markets API."
      : null,
    limitations: fdvToRevenue
      ? fdvRevSpec.accountingNotes
      : "Unavailable because FDV or annualized net protocol revenue is missing/zero.",
    rawInputs: {
      fdv_usd: resolvedFdv?.toFixed(2) ?? null,
      fdv_basis: hasAuthoritativeFdv ? "authoritative_onchain_supply_x_spot" : "coingecko_reported_fdv",
      annualized_revenue_run_rate: annualizedRevenue?.toFixed(2) ?? null,
    },
  });

  // --- 8. Deterministic Revenue Quality & Evidence Confidence Score (0-100) ---
  // Formula:
  //   40% * (populated & verified/reported weighted coverage)
  // + 25% * (independent-operator corroboration ratio)
  // + 15% * (data freshness ratio)
  // + 20% * (wash-risk integrity factor)
  const coreMetricsCount = metrics.length;
  let verifiedWeightSum = new Decimal(0);
  for (const m of metrics) {
    if (m.verificationStatus === "VERIFIED") verifiedWeightSum = verifiedWeightSum.plus(1);
    else if (m.verificationStatus === "REPORTED") verifiedWeightSum = verifiedWeightSum.plus("0.70");
    else if (m.verificationStatus === "ESTIMATED") verifiedWeightSum = verifiedWeightSum.plus("0.60");
    else if (m.verificationStatus === "RISK_SIGNAL") verifiedWeightSum = verifiedWeightSum.plus("0.50");
  }
  const coverageRatio = coreMetricsCount > 0 ? verifiedWeightSum.div(coreMetricsCount) : new Decimal(0);

  const corrRatio =
    input.independentCorroboratedMetricRatio ??
    (input.supply.independentOperatorCount >= 2 ? new Decimal("0.75") : new Decimal("0.35"));
  const freshnessRatio = input.evidenceFreshnessRatio ?? new Decimal("1");

  let washIntegrity = new Decimal("0.50"); // neutral if UNAVAILABLE
  if (input.washActivity.riskIndicatorLevel === "LOW") washIntegrity = new Decimal("1.00");
  else if (input.washActivity.riskIndicatorLevel === "MODERATE") washIntegrity = new Decimal("0.70");
  else if (input.washActivity.riskIndicatorLevel === "ELEVATED") washIntegrity = new Decimal("0.35");
  else if (input.washActivity.riskIndicatorLevel === "HIGH") washIntegrity = new Decimal("0.10");

  const confidenceScore = coverageRatio
    .mul(40)
    .plus(corrRatio.mul(25))
    .plus(freshnessRatio.mul(15))
    .plus(washIntegrity.mul(20))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const confSpec = METRIC_ACCOUNTING_SPECS.evidence_confidence_score!;
  metrics.push({
    metricKey: "evidence_confidence_score",
    metricLabel: confSpec.label,
    value: confidenceScore,
    unit: confSpec.unit,
    currency: null,
    windowType: "POINT_IN_TIME",
    windowStart: null,
    windowEnd: computedAt,
    verificationStatus: "ESTIMATED",
    sourceClassification: "DERIVED",
    definition: confSpec.definition,
    formula: confSpec.formula,
    assumptions: "Deterministic weighted composite (40% coverage, 25% operator independence, 15% freshness, 20% wash integrity).",
    limitations: "Model-derived composite score (ESTIMATED); inspect individual Evidence Centre records for underlying proofs.",
    rawInputs: {
      coverage_ratio: coverageRatio.toFixed(4),
      corroboration_ratio: corrRatio.toFixed(4),
      freshness_ratio: freshnessRatio.toFixed(4),
      wash_integrity: washIntegrity.toFixed(4),
    },
  });

  const series = buildTimeSeries(feePoints, revPoints);

  return {
    protocolName: input.protocolName,
    tokenSymbol: input.tokenSymbol,
    selectedWindowDays: input.selectedWindowDays,
    computedAt,
    metrics,
    series,
    accountingDisclosures: disclosures,
  };
}
