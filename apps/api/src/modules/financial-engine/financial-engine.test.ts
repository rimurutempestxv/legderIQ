import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";
import { scaleTokenAmount } from "../onchain-baseline/viem-reader.js";
import {
  normalizeTelegraphResponse,
  reconcileTokenSupply,
  type NormalizedWashTrading,
} from "../normalization/service.js";
import { analyzeWashActivity } from "../wash-activity/service.js";
import { computeGrowthPct, computeTokenIncomeStatement } from "./service.js";
import type { DailySeriesPoint, DefiLlamaProtocolFinancials } from "../onchain-baseline/defillama.js";

function makeDailyPoints(days: number, dailyAmount: string, startDateIso = "2026-09-01"): DailySeriesPoint[] {
  const startMs = Date.parse(`${startDateIso}T00:00:00.000Z`);
  return Array.from({ length: days }, (_, idx) => {
    const tsSec = Math.floor((startMs + idx * 86_400_000) / 1000);
    return {
      timestampSec: tsSec,
      dateUtc: new Date(tsSec * 1000).toISOString().slice(0, 10),
      amountUsd: new Decimal(dailyAmount),
    };
  });
}

describe("Phase 4 — Financial Calculation Engine, Supply Scaling, Normalization & Wash Analysis", () => {
  it("scales 18-decimal (UNI), 6-decimal (USDC), and 8-decimal (WBTC) token supplies with exact decimal.js precision", () => {
    expect(scaleTokenAmount(1000000000000000000000000000n, 18).toFixed(0)).toBe("1000000000");
    expect(scaleTokenAmount(45178343431496577n, 6).toFixed(6)).toBe("45178343431.496577");
    expect(scaleTokenAmount(15324567890123n, 8).toFixed(8)).toBe("153245.67890123");
    expect(scaleTokenAmount(123456n, 0).toFixed(0)).toBe("123456");
  });

  it("never coerces missing net revenue deductions or paying addresses to 0 (explicit UNAVAILABLE)", () => {
    const defillama: DefiLlamaProtocolFinancials = {
      slug: "no-rev-protocol",
      protocolName: "NoRevDEX",
      fetchedAt: "2026-11-29T00:00:00.000Z",
      sourceName: "DefiLlama Fees & Revenue API",
      operatorHost: "api.llama.fi",
      grossFees: {
        total24h: new Decimal("100000"),
        total7d: new Decimal("700000"),
        total30d: new Decimal("3000000"),
        totalAllTime: new Decimal("50000000"),
        dailyPoints: makeDailyPoints(60, "100000"),
        endpointUrl: "https://api.llama.fi/summary/fees/no-rev?dataType=dailyFees",
      },
      protocolRevenue: null, // Deductions unavailable!
      methodology: null,
      limitations: [],
    };

    const supply = reconcileTokenSupply({ onchain: null, coingecko: null });
    const wash = analyzeWashActivity({ subject: "NOREV", telegraphWash: null });

    const stmt = computeTokenIncomeStatement({
      protocolName: "NoRevDEX",
      tokenSymbol: "NOREV",
      selectedWindowDays: 30,
      defillama,
      supply,
      washActivity: wash,
      payingAddresses: null,
      telegraphTokenHolderCount: {
        count: new Decimal("42000"),
        minerSlug: "livecert",
        observedAt: "2026-11-29T00:00:00.000Z",
      },
    });

    const byKey = new Map(stmt.metrics.map((m) => [m.metricKey, m]));
    expect(byKey.get("gross_protocol_fees_30d")?.value?.toFixed(2)).toBe("3000000.00");
    expect(byKey.get("gross_protocol_fees_30d")?.verificationStatus).toBe("REPORTED");

    // Net revenue & take rate MUST be null + UNAVAILABLE, NOT 0
    expect(byKey.get("net_protocol_revenue_30d")?.value).toBeNull();
    expect(byKey.get("net_protocol_revenue_30d")?.verificationStatus).toBe("UNAVAILABLE");
    expect(byKey.get("protocol_take_rate_pct")?.value).toBeNull();
    expect(byKey.get("protocol_take_rate_pct")?.verificationStatus).toBe("UNAVAILABLE");

    // Annualized fees still computed from 30D gross fees, while revenue run-rate & P/S & FDV/Rev MUST stay UNAVAILABLE
    expect(byKey.get("annualized_fee_run_rate")?.value?.toFixed(2)).toBe("36500000.00");
    expect(byKey.get("annualized_revenue_run_rate")?.value).toBeNull();
    expect(byKey.get("annualized_revenue_run_rate")?.verificationStatus).toBe("UNAVAILABLE");
    expect(byKey.get("price_to_fees_ratio")?.value).toBeNull();
    expect(byKey.get("price_to_sales_ratio")?.value).toBeNull();
    expect(byKey.get("fdv_to_revenue_ratio")?.value).toBeNull();

    // Active paying addresses MUST stay UNAVAILABLE even when token_holder_count is present!
    expect(byKey.get("active_paying_addresses")?.value).toBeNull();
    expect(byKey.get("active_paying_addresses")?.verificationStatus).toBe("UNAVAILABLE");
    expect(byKey.get("revenue_per_paying_address")?.value).toBeNull();
    expect(byKey.get("token_holder_count")?.value?.toFixed(0)).toBe("42000");
  });

  it("computes deterministic take rate, growth rates, and aligned revenue-per-paying-address", () => {
    const prev30 = makeDailyPoints(30, "10000", "2026-09-01"); // $300,000
    const last30 = makeDailyPoints(30, "15000", "2026-10-01"); // $450,000 (+50% growth)
    const revPoints = [...prev30, ...last30];
    const feePoints = makeDailyPoints(60, "100000", "2026-09-01"); // $3,000,000 per 30d -> 15% take rate

    const defillama: DefiLlamaProtocolFinancials = {
      slug: "test-proto",
      protocolName: "TestProto",
      fetchedAt: "2026-11-29T00:00:00.000Z",
      sourceName: "DefiLlama Fees & Revenue API",
      operatorHost: "api.llama.fi",
      grossFees: {
        total24h: new Decimal("100000"),
        total7d: new Decimal("700000"),
        total30d: new Decimal("3000000"),
        totalAllTime: new Decimal("6000000"),
        dailyPoints: feePoints,
        endpointUrl: "https://api.llama.fi/fees",
      },
      protocolRevenue: {
        total24h: new Decimal("15000"),
        total7d: new Decimal("105000"),
        total30d: new Decimal("450000"),
        totalAllTime: new Decimal("750000"),
        dailyPoints: revPoints,
        endpointUrl: "https://api.llama.fi/rev",
      },
      methodology: null,
      limitations: [],
    };

    const supply = reconcileTokenSupply({
      onchain: {
        networkSlug: "ethereum-mainnet",
        chainId: 1,
        caip2Id: "eip155:1",
        rpcHost: "ethereum-rpc.publicnode.com",
        contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
        blockNumber: 21_500_000n,
        observedAt: "2026-11-29T00:00:00.000Z",
        hasBytecode: true,
        symbol: "UNI",
        name: "Uniswap",
        decimals: 18,
        rawTotalSupply: "1000000000000000000000000000",
        normalizedTotalSupply: new Decimal("1000000000"),
        isProxy: false,
        proxyStandard: "NONE",
        implementationAddress: null,
      },
      telegraph: {
        totalSupply: new Decimal("1000000000"),
        operatorHost: "tsup-llama.telegraph.network",
        minerSlug: "tsup-llama",
      },
      coingecko: {
        coingeckoId: "uniswap",
        symbol: "UNI",
        name: "Uniswap",
        sourceName: "CoinGecko Markets API",
        operatorHost: "api.coingecko.com",
        endpointUrl: "https://api.coingecko.com/api/v3/coins/markets",
        fetchedAt: "2026-11-29T00:00:00.000Z",
        lastUpdated: "2026-11-29T00:00:00.000Z",
        priceUsd: new Decimal("5.00"),
        marketCapUsd: new Decimal("3000000000"),
        fdvUsd: new Decimal("5000000000"),
        volume24hUsd: new Decimal("150000000"),
        circulatingSupply: new Decimal("600000000"),
        reportedTotalSupply: new Decimal("885280418.79"), // Deliberate real-world discrepancy!
        maxSupply: new Decimal("1000000000"),
      },
    });

    // Supply contradiction with CoinGecko must be caught automatically!
    expect(supply.discrepancies.find((d) => d.comparedSource.includes("CoinGecko"))?.severity).toBe("CONTRADICTION");
    expect(supply.discrepancies.find((d) => d.comparedSource.includes("Telegraph"))?.severity).toBe("ALIGNED");
    expect(supply.independentOperatorCount).toBe(3);

    const wash = analyzeWashActivity({
      subject: "UNI",
      telegraphWash: {
        normalized: {
          subject: "UNI",
          verdict: "organic",
          washVolumePct: new Decimal("2.1"),
          signals: ["Low counterparty concentration across top pools"],
          summary: "Activity appears broadly organic.",
        },
        operatorHost: "txlens.io",
        minerSlug: "txlens",
        receiptHash: "0x1234",
      },
      supportingBaseline: {
        volume24hUsd: new Decimal("150000000"),
        marketCapUsd: new Decimal("3000000000"),
        grossFees24hUsd: new Decimal("100000"),
      },
    });
    expect(wash.riskIndicatorLevel).toBe("LOW");
    expect(wash.disclaimer).toMatch(/risk indicators/i);

    const stmt = computeTokenIncomeStatement({
      protocolName: "TestProto",
      tokenSymbol: "UNI",
      selectedWindowDays: 30,
      defillama,
      supply,
      washActivity: wash,
      payingAddresses: {
        count: new Decimal("15000"),
        windowDays: 30,
        windowStart: "2026-10-01T00:00:00.000Z",
        windowEnd: "2026-10-30T23:59:59.999Z",
        verificationStatus: "VERIFIED",
        dataSource: "Mainnet Log Index",
      },
      marketValuation: {
        marketCapUsd: new Decimal("3000000000"),
        fdvUsd: new Decimal("4426402093.95"), // Stale CoinGecko FDV — engine must prefer authoritative 1B * $5 = $5B
        priceUsd: new Decimal("5.00"),
        sourceName: "CoinGecko Markets API",
      },
    });

    const byKey = new Map(stmt.metrics.map((m) => [m.metricKey, m]));
    expect(byKey.get("protocol_take_rate_pct")?.value?.toFixed(2)).toBe("15.00");
    expect(byKey.get("revenue_growth_30d_pct")?.value?.toFixed(2)).toBe("50.00");
    expect(byKey.get("revenue_per_paying_address")?.value?.toFixed(2)).toBe("30.00"); // 450,000 / 15,000
    // Valuation multiples:
    // Ann. Fees = 3,000,000 * 365 / 30 = 36,500,000
    // Ann. Rev  = 450,000 * 365 / 30   = 5,475,000
    // P/F       = 3,000,000,000 / 36,500,000 = 82.19178...
    // P/S       = 3,000,000,000 / 5,475,000  = 547.94520...
    // FDV/Rev   = (1,000,000,000 * 5.00) / 5,475,000 = 913.24200...
    expect(byKey.get("annualized_fee_run_rate")?.value?.toFixed(2)).toBe("36500000.00");
    expect(byKey.get("annualized_revenue_run_rate")?.value?.toFixed(2)).toBe("5475000.00");
    expect(byKey.get("price_to_fees_ratio")?.value?.toFixed(2)).toBe("82.19");
    expect(byKey.get("price_to_sales_ratio")?.value?.toFixed(2)).toBe("547.95");
    expect(byKey.get("fdv_to_revenue_ratio")?.value?.toFixed(2)).toBe("913.24");
    expect(byKey.get("fdv_to_revenue_ratio")?.rawInputs.fdv_basis).toBe("authoritative_onchain_supply_x_spot");
    expect(byKey.get("evidence_confidence_score")?.value?.gt(70)).toBe(true);
    expect(stmt.series.daily.length).toBe(60);
    expect(stmt.series.monthly.length).toBeGreaterThanOrEqual(2);
  });

  it("handles zero prior growth base safely and rejects invalid or stale Telegraph payloads", () => {
    expect(computeGrowthPct(new Decimal("100"), new Decimal("0"))).toBeNull();

    // Out-of-range wash percentage (> 100%)
    const badWash = normalizeTelegraphResponse(TELEGRAPH_INTENTS.WASH_TRADING_DETECTION, {
      answer: { verdict: "wash_trading", wash_volume_pct: 145 },
    });
    expect(badWash.schemaValid).toBe(false);

    // Stale TVL observation timestamp
    const staleTvl = normalizeTelegraphResponse(
      TELEGRAPH_INTENTS.TVL_LOOKUP,
      { answer: { protocol_or_chain: "Uniswap", tvl_usd: 5_000_000_000, as_of: "2020-01-01T00:00:00Z" } },
      24,
    );
    expect(staleTvl.isStale).toBe(true);

    // Same-operator wash corroboration collapse
    const normWash: NormalizedWashTrading = {
      subject: "UNI",
      verdict: "likely_wash_trading",
      washVolumePct: new Decimal("28.5"),
      signals: ["Repeated circular transfers"],
      summary: "Elevated risk indicator observed.",
    };
    const washCheck = analyzeWashActivity({
      subject: "UNI",
      telegraphWash: {
        normalized: normWash,
        operatorHost: "shared-miner.example.com",
        minerSlug: "miner-a",
        receiptHash: "0x1",
      },
      additionalTelegraphChecks: [{ operatorHost: "shared-miner.example.com", minerSlug: "miner-b" }],
    });
    expect(washCheck.riskIndicatorLevel).toBe("ELEVATED");
    expect(washCheck.verificationStatus).toBe("RISK_SIGNAL");
    expect(washCheck.supportingCrossChecks.independentOperatorCount).toBe(1);
    expect(washCheck.limitations.some((l) => l.includes("same operator"))).toBe(true);
  });
});
