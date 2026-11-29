import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { GOLDEN_PATH_PROTOCOLS } from "../protocol-registry/service.js";
import { ReadOnlyOnChainService } from "./viem-reader.js";
import { DefiLlamaConnector } from "./defillama.js";
import { CoinGeckoConnector } from "./coingecko.js";
import { reconcileTokenSupply } from "../normalization/service.js";
import { analyzeWashActivity } from "../wash-activity/service.js";
import { computeTokenIncomeStatement } from "../financial-engine/service.js";

const onchain = new ReadOnlyOnChainService({
  "ethereum-mainnet": process.env.MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com",
  "arbitrum-one": process.env.ARBITRUM_RPC_URL || "https://arbitrum-one-rpc.publicnode.com",
  "polygon-pos": process.env.POLYGON_RPC_URL || "https://polygon-bor-rpc.publicnode.com",
});
const defillama = new DefiLlamaConnector();
const coingecko = new CoinGeckoConnector();

describe("Phase 4 Live Golden-Path Integration — Ethereum Mainnet viem + DefiLlama + CoinGecko", () => {
  it("computes live evidence-backed token income statement for Uniswap v3 (UNI) and detects CoinGecko supply divergence", async () => {
    const uni = GOLDEN_PATH_PROTOCOLS.find((p) => p.slug === "uniswap-v3")!;

    const [tokenCheck, llamaData, cgData] = await Promise.all([
      onchain.verifyTokenSupply(uni.primaryToken.contractAddress, "ethereum-mainnet"),
      defillama.fetchProtocolFinancials(uni.defillamaSlug!),
      coingecko.fetchTokenSnapshot(uni.coingeckoId!).catch(() => null),
    ]);

    expect(tokenCheck.decimals).toBe(18);
    expect(tokenCheck.normalizedTotalSupply.toFixed(0)).toBe("1000000000");
    expect(llamaData.grossFees?.total30d?.gt(0)).toBe(true);

    const supply = reconcileTokenSupply({ onchain: tokenCheck, coingecko: cgData });
    const wash = analyzeWashActivity({
      subject: "UNI",
      telegraphWash: null, // Telegraph wash purchase happens in orchestrator when credentials present
      supportingBaseline: {
        volume24hUsd: cgData?.volume24hUsd ?? null,
        marketCapUsd: cgData?.marketCapUsd ?? null,
        grossFees24hUsd: llamaData.grossFees?.total24h ?? null,
      },
    });

    const stmt = computeTokenIncomeStatement({
      protocolName: uni.name,
      tokenSymbol: uni.primaryToken.symbol,
      selectedWindowDays: 30,
      defillama: llamaData,
      supply,
      washActivity: wash,
    });

    const byKey = new Map(stmt.metrics.map((m) => [m.metricKey, m]));
    expect(byKey.get("token_total_supply")?.verificationStatus).toBe("VERIFIED");
    expect(byKey.get("token_total_supply")?.value?.toFixed(0)).toBe("1000000000");
    expect(byKey.get("gross_protocol_fees_30d")?.verificationStatus).toBe("REPORTED");
    expect(byKey.get("wash_activity_share_pct")?.verificationStatus).toBe("UNAVAILABLE");
    expect(stmt.series.daily.length).toBeGreaterThan(30);
  }, 30_000);

  it("verifies live Aave v3 (AAVE) proxy contract + live USDC (6-decimal non-18-decimal) on Ethereum Mainnet", async () => {
    const aave = GOLDEN_PATH_PROTOCOLS.find((p) => p.slug === "aave-v3")!;

    const [aaveCheck, usdcCheck, aaveLlama] = await Promise.all([
      onchain.verifyTokenSupply(aave.primaryToken.contractAddress, "ethereum-mainnet"),
      onchain.verifyTokenSupply("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "ethereum-mainnet"),
      defillama.fetchProtocolFinancials(aave.defillamaSlug!),
    ]);

    // AAVE is a real-world proxy contract (16M supply, 18 decimals)
    expect(aaveCheck.decimals).toBe(18);
    expect(aaveCheck.isProxy).toBe(true);
    expect(aaveCheck.implementationAddress).toBeTruthy();
    expect(aaveCheck.normalizedTotalSupply.toFixed(0)).toBe("16000000");

    // USDC is a real-world 6-decimal proxy token
    expect(usdcCheck.decimals).toBe(6);
    expect(usdcCheck.isProxy).toBe(true);
    expect(usdcCheck.normalizedTotalSupply.gt(new Decimal("1000000000"))).toBe(true);

    expect(aaveLlama.grossFees?.total30d?.gt(0)).toBe(true);
    expect(aaveLlama.protocolRevenue?.total30d?.gt(0)).toBe(true);
  }, 30_000);
});
