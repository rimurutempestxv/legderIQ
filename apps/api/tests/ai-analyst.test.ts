import { describe, expect, it, vi } from "vitest";
import { Decimal } from "decimal.js";
import { ProtocolRegistry } from "../src/modules/protocol-registry/service.js";
import {
  DEFAULT_GEMINI_MODEL,
  LedgerIqAnalystService,
} from "../src/modules/ai-analyst/service.js";
import type { ReadOnlyOnChainService } from "../src/modules/onchain-baseline/viem-reader.js";
import type { DefiLlamaConnector } from "../src/modules/onchain-baseline/defillama.js";
import type { CoinGeckoConnector } from "../src/modules/onchain-baseline/coingecko.js";

function createMockConnectors() {
  const registry = new ProtocolRegistry();

  const onchain = {
    verifyTokenSupply: vi.fn(async (addr: `0x${string}`) => {
      const isAave = addr.toLowerCase() === "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9";
      return {
        networkSlug: "ethereum-mainnet" as const,
        chainId: 1,
        caip2Id: "eip155:1",
        rpcHost: "ethereum-rpc.publicnode.com",
        contractAddress: addr,
        blockNumber: 22_000_123n,
        observedAt: new Date().toISOString(),
        hasBytecode: true,
        symbol: isAave ? "AAVE" : "UNI",
        name: isAave ? "Aave Token" : "Uniswap",
        decimals: 18,
        rawTotalSupply: isAave ? "16000000000000000000000000" : "1000000000000000000000000000",
        normalizedTotalSupply: new Decimal(isAave ? "16000000" : "1000000000"),
        isProxy: isAave,
        proxyStandard: isAave ? ("ZEPPELIN_UNSTRUCTURED" as const) : ("NONE" as const),
        implementationAddress: isAave ? ("0x1111111111111111111111111111111111111111" as const) : null,
      };
    }),
  } as unknown as ReadOnlyOnChainService;

  const defillama = {
    fetchProtocolFinancials: vi.fn(async (slug: string) => {
      const isAave = slug === "aave";
      return {
        slug,
        protocolName: isAave ? "Aave" : "Uniswap",
        fetchedAt: new Date().toISOString(),
        sourceName: "DefiLlama Fees & Revenue API" as const,
        operatorHost: "api.llama.fi",
        grossFees: {
          total24h: new Decimal(isAave ? "1200000" : "2000000"),
          total7d: new Decimal(isAave ? "8400000" : "14000000"),
          total30d: new Decimal(isAave ? "36000000" : "60000000"),
          totalAllTime: new Decimal("1000000000"),
          dailyPoints: [],
          endpointUrl: `https://api.llama.fi/summary/fees/${slug}?dataType=dailyFees`,
        },
        protocolRevenue: {
          total24h: new Decimal(isAave ? "240000" : "200000"),
          total7d: new Decimal(isAave ? "1680000" : "1400000"),
          total30d: new Decimal(isAave ? "7200000" : "6000000"),
          totalAllTime: new Decimal("100000000"),
          dailyPoints: [],
          endpointUrl: `https://api.llama.fi/summary/fees/${slug}?dataType=dailyRevenue`,
        },
        methodology: null,
        limitations: [],
      };
    }),
  } as unknown as DefiLlamaConnector;

  const coingecko = {
    fetchTokenSnapshot: vi.fn(async (id: string) => ({
      coingeckoId: id,
      symbol: id === "aave" ? "AAVE" : "UNI",
      name: id === "aave" ? "Aave" : "Uniswap",
      sourceName: "CoinGecko Markets API" as const,
      operatorHost: "api.coingecko.com",
      endpointUrl: `https://api.coingecko.com/api/v3/coins/markets?ids=${id}`,
      fetchedAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString(),
      priceUsd: new Decimal("10"),
      marketCapUsd: new Decimal("6000000000"),
      fdvUsd: new Decimal("10000000000"),
      volume24hUsd: new Decimal("250000000"),
      circulatingSupply: new Decimal("600000000"),
      reportedTotalSupply: new Decimal("1000000000"),
      maxSupply: new Decimal("1000000000"),
    })),
  } as unknown as CoinGeckoConnector;

  return { registry, onchain, defillama, coingecko };
}

describe("LedgerIqAnalystService", () => {
  it("substitutes deprecated Gemini model names with gemini-4-hydrogen", () => {
    const { registry, onchain, defillama, coingecko } = createMockConnectors();
    const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko, {
      model: "gemini-2.5-flash",
    });
    expect(analyst.activeModel).toBe(DEFAULT_GEMINI_MODEL);
    expect(analyst.isGeminiConfigured).toBe(false);
  });

  it("answers protocol take-rate questions deterministically with decimal.js and citations", async () => {
    const { registry, onchain, defillama, coingecko } = createMockConnectors();
    const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko);

    const res = await analyst.ask("What is Uniswap v3 30D take rate?");
    expect(res.mode).toBe("deterministic_grounded");
    expect(res.toolsUsed).toContain("get_protocol_financials");
    // 6,000,000 / 60,000,000 = 10.00%
    expect(res.answer).toContain("10.00%");
    expect(res.highlights.some((h) => h.label.includes("Take Rate") && h.value === "10.00%")).toBe(true);
    expect(res.citations.length).toBeGreaterThanOrEqual(2);
    expect(res.suggestedAudit?.protocolSlug).toBe("uniswap-v3");
  });

  it("inspects raw 0x EVM token addresses via read-only viem", async () => {
    const { registry, onchain, defillama, coingecko } = createMockConnectors();
    const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko);

    const res = await analyst.ask("Audit 0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9");
    expect(res.toolsUsed).toEqual(["inspect_evm_token"]);
    expect(res.answer).toContain("16.00M AAVE");
    expect(res.answer).toContain("ZEPPELIN_UNSTRUCTURED");
    expect(res.suggestedAudit?.customAddress).toBe("0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9");
  });

  it("compares Uniswap v3 vs Aave v3 side-by-side", async () => {
    const { registry, onchain, defillama, coingecko } = createMockConnectors();
    const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko);

    const res = await analyst.ask("Compare Uniswap v3 vs Aave v3");
    expect(res.toolsUsed).toEqual(["compare_protocols"]);
    expect(res.answer).toContain("Uniswap v3 (UNI)");
    expect(res.answer).toContain("Aave v3 (AAVE)");
    expect(res.answer).toContain("20.00%"); // 7.2M / 36M
  });
});
