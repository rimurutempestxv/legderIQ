// =============================================================================
// Authoritative Metric Accounting Definitions (Section 11)
// =============================================================================
// Prevents conflating Gross Protocol Fees, Net Protocol Revenue, and Token-Holder
// Revenue. Every financial metric rendered in UI tooltips & reports reads from
// this canonical specification.

export interface MetricAccountingSpec {
  metricKey: string;
  label: string;
  unit: string;
  currency: string | null;
  definition: string;
  formula: string;
  requiredInputs: string[];
  accountingNotes: string;
}

export const METRIC_ACCOUNTING_SPECS: Readonly<Record<string, MetricAccountingSpec>> = {
  gross_protocol_fees_30d: {
    metricKey: "gross_protocol_fees_30d",
    label: "Gross Protocol Fees (30D)",
    unit: "USD",
    currency: "USD",
    definition:
      "Total user-paid fees generated across the protocol over the trailing 30-day UTC window before supply-side payouts (LP fees / lender interest).",
    formula: "SUM(daily_gross_fees_usd[t]) for t in [T-30d, T]",
    requiredInputs: ["defillama.dailyFees[30d]"],
    accountingNotes:
      "Gross fees are NOT protocol revenue or token-holder revenue. Supply-side participants (e.g., Uniswap LPs or Aave depositors) typically receive the majority.",
  },
  net_protocol_revenue_30d: {
    metricKey: "net_protocol_revenue_30d",
    label: "Net Protocol Revenue (30D)",
    unit: "USD",
    currency: "USD",
    definition:
      "Portion of gross fees retained by the protocol treasury or fee collector after supply-side deductions, ONLY reported when explicit deduction/revenue data exists.",
    formula: "SUM(daily_protocol_revenue_usd[t]) = Gross Fees - Supply-Side Payouts (when declared)",
    requiredInputs: ["defillama.dailyRevenue[30d]"],
    accountingNotes:
      "Distinct from token-holder distributions (buybacks/staking) and token value accrual. Marked UNAVAILABLE if deductions are undisclosed.",
  },
  protocol_take_rate_pct: {
    metricKey: "protocol_take_rate_pct",
    label: "Protocol Take Rate",
    unit: "PERCENT",
    currency: null,
    definition: "Share of gross user fees retained by the protocol over the active window.",
    formula: "(net_protocol_revenue_30d / gross_protocol_fees_30d) * 100",
    requiredInputs: ["net_protocol_revenue_30d", "gross_protocol_fees_30d"],
    accountingNotes: "Marked UNAVAILABLE when gross fees are zero or net revenue is unavailable.",
  },
  revenue_growth_7d_pct: {
    metricKey: "revenue_growth_7d_pct",
    label: "Revenue Growth (7D vs Prior 7D)",
    unit: "PERCENT",
    currency: null,
    definition: "Percentage change in protocol revenue between the trailing 7 days and the immediately preceding 7-day window.",
    formula: "((rev_last_7d - rev_prev_7d) / rev_prev_7d) * 100",
    requiredInputs: ["defillama.dailyRevenue[last_7d]", "defillama.dailyRevenue[prev_7d]"],
    accountingNotes: "Requires identical 7-day UTC windows with non-zero prior base.",
  },
  revenue_growth_30d_pct: {
    metricKey: "revenue_growth_30d_pct",
    label: "Revenue Growth (30D vs Prior 30D)",
    unit: "PERCENT",
    currency: null,
    definition: "Percentage change in protocol revenue between the trailing 30 days and the immediately preceding 30-day window.",
    formula: "((rev_last_30d - rev_prev_30d) / rev_prev_30d) * 100",
    requiredInputs: ["defillama.dailyRevenue[last_30d]", "defillama.dailyRevenue[prev_30d]"],
    accountingNotes: "Marked UNAVAILABLE if fewer than 60 daily observations exist or prior base is 0.",
  },
  active_paying_addresses: {
    metricKey: "active_paying_addresses",
    label: "Active Paying Addresses",
    unit: "ADDRESSES",
    currency: null,
    definition:
      "Count of distinct on-chain addresses executing fee-generating interactions within the observation window.",
    formula: "COUNT(DISTINCT payer_address) from verified log sample or Telegraph intelligence",
    requiredInputs: ["onchain.fee_event_payers OR telegraph.holder_proxy"],
    accountingNotes:
      "Never fabricated. If fee-payer logs are not directly indexed for the full window, either explicitly mark UNAVAILABLE or separate distinct token holder count (`TOKEN_HOLDER_COUNT_GENERAL`) as an explicit proxy.",
  },
  revenue_per_paying_address: {
    metricKey: "revenue_per_paying_address",
    label: "Revenue per Paying Address",
    unit: "USD_PER_ADDRESS",
    currency: "USD",
    definition: "Average protocol revenue generated per distinct active paying address over the same window.",
    formula: "net_protocol_revenue_window / active_paying_addresses",
    requiredInputs: ["net_protocol_revenue_window", "active_paying_addresses"],
    accountingNotes: "Strictly marked UNAVAILABLE if active_paying_addresses is unavailable or windows mismatch.",
  },
  token_total_supply: {
    metricKey: "token_total_supply",
    label: "Token Total Supply",
    unit: "TOKENS",
    currency: null,
    definition: "Authoritative total ERC-20 token supply scaled by on-chain contract decimals().",
    formula: "Decimal(raw_totalSupply) / 10^decimals",
    requiredInputs: ["viem.mainnet.totalSupply()", "viem.mainnet.decimals()"],
    accountingNotes:
      "Cross-checked against Telegraph TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL and CoinGecko; discrepancies are flagged in Evidence Centre.",
  },
  token_circulating_supply: {
    metricKey: "token_circulating_supply",
    label: "Circulating Supply",
    unit: "TOKENS",
    currency: null,
    definition: "Externally reported liquid token supply excluding locked treasury/vesting allocations.",
    formula: "coingecko.circulating_supply (tagged REPORTED)",
    requiredInputs: ["coingecko.circulating_supply"],
    accountingNotes: "Always tagged REPORTED (not VERIFIED on-chain) unless independently verified via locked-contract subtraction.",
  },
  wash_activity_share_pct: {
    metricKey: "wash_activity_share_pct",
    label: "Potential Wash Activity Share",
    unit: "PERCENT",
    currency: null,
    definition: "Estimated percentage of observed volume exhibiting wash-activity risk indicators.",
    formula: "telegraph.WASH_TRADING_DETECTION_GENERAL.wash_volume_pct",
    requiredInputs: ["telegraph.WASH_TRADING_DETECTION_GENERAL"],
    accountingNotes:
      "Presented strictly as a risk indicator (RISK_SIGNAL), never as an automated accusation of fraud.",
  },
  evidence_confidence_score: {
    metricKey: "evidence_confidence_score",
    label: "Revenue Quality & Evidence Confidence",
    unit: "PERCENT",
    currency: null,
    definition:
      "Deterministic composite score reflecting share of metrics backed by independent live verification, operator diversity, data freshness, and absence of unresolved wash-activity risk signals.",
    formula: "Weighted deterministic sum of verified coverage (40%) + independent corroboration (25%) + freshness (15%) + wash-risk integrity (20%)",
    requiredInputs: ["evidence_records[]", "wash_activity_findings[]"],
    accountingNotes: "100% deterministic calculation in decimal.js; never generated by an LLM.",
  },
  annualized_fee_run_rate: {
    metricKey: "annualized_fee_run_rate",
    label: "Annualized Fee Run-Rate",
    unit: "USD",
    currency: "USD",
    definition: "Straight-line annualized gross protocol fees projected from the trailing 30-day UTC window.",
    formula: "gross_protocol_fees_30d * (365 / 30)",
    requiredInputs: ["gross_protocol_fees_30d"],
    accountingNotes: "Assumes trailing 30D user fee cadence persists for 365 days; does not adjust for seasonality.",
  },
  annualized_revenue_run_rate: {
    metricKey: "annualized_revenue_run_rate",
    label: "Annualized Revenue Run-Rate",
    unit: "USD",
    currency: "USD",
    definition: "Straight-line annualized net protocol revenue projected from the trailing 30-day UTC window.",
    formula: "net_protocol_revenue_30d * (365 / 30)",
    requiredInputs: ["net_protocol_revenue_30d"],
    accountingNotes: "Strictly marked UNAVAILABLE if explicit 30D net protocol revenue is unavailable.",
  },
  price_to_fees_ratio: {
    metricKey: "price_to_fees_ratio",
    label: "P/F Ratio (Market Cap / Ann. Fees)",
    unit: "MULTIPLE",
    currency: null,
    definition: "Circulating market capitalization divided by annualized gross protocol fees.",
    formula: "market_cap_usd / annualized_fee_run_rate",
    requiredInputs: ["coingecko.market_cap_usd", "annualized_fee_run_rate"],
    accountingNotes: "Lower multiples indicate higher gross fee yield relative to circulating valuation; does not reflect protocol take rate.",
  },
  price_to_sales_ratio: {
    metricKey: "price_to_sales_ratio",
    label: "P/S Ratio (Market Cap / Ann. Revenue)",
    unit: "MULTIPLE",
    currency: null,
    definition: "Circulating market capitalization divided by annualized net protocol revenue.",
    formula: "market_cap_usd / annualized_revenue_run_rate",
    requiredInputs: ["coingecko.market_cap_usd", "annualized_revenue_run_rate"],
    accountingNotes: "Marked UNAVAILABLE when net protocol revenue or circulating market cap is unavailable or non-positive.",
  },
  fdv_to_revenue_ratio: {
    metricKey: "fdv_to_revenue_ratio",
    label: "FDV / Annualized Revenue",
    unit: "MULTIPLE",
    currency: null,
    definition: "Fully diluted valuation (authoritative on-chain total supply × spot price when available) divided by annualized net protocol revenue.",
    formula: "fdv_usd / annualized_revenue_run_rate",
    requiredInputs: ["authoritative_total_supply * spot_price_usd (or coingecko.fdv_usd)", "annualized_revenue_run_rate"],
    accountingNotes: "Prefers authoritative Ethereum Mainnet viem totalSupply() × spot price over externally reported CoinGecko FDV.",
  },
};
