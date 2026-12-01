import { describe, expect, it, vi } from "vitest";
import { Decimal } from "decimal.js";
import { GOLDEN_PATH_PROTOCOLS } from "../src/modules/protocol-registry/service.js";
import {
  deserializeJobFromStorage,
  isRealDatabaseUrl,
  PrismaResearchPersistence,
  serializeJobForStorage,
} from "../src/modules/persistence/prisma-store.js";
import type { FullResearchJobState } from "../src/modules/orchestrator/service.js";
import type { PrismaClient } from "@crypto-intel/db";

function buildSampleJob(): FullResearchJobState {
  const proto = GOLDEN_PATH_PROTOCOLS[0]!;
  return {
    id: "11111111-1111-4111-8111-111111111111",
    protocol: proto,
    status: "COMPLETED_WITH_GAPS",
    progressPercent: 100,
    currentStageMessage: "Research completed with 1 disclosed gap.",
    windowDays: 30,
    pinnedMainnetBlock: "22000123",
    budgetCapUsd: new Decimal("0.500000"),
    totalSpentUsd: new Decimal("0.045000"),
    telegraphCallsUsed: 2,
    maxTelegraphCalls: 6,
    dryRun: false,
    tasks: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        taskKey: "onchain:viem",
        taskType: "ONCHAIN_VIEM_READ",
        label: "Ethereum Mainnet viem audit",
        status: "SUCCEEDED",
        targetIntent: null,
        message: "Verified block #22000123",
        startedAt: "2026-12-01T00:00:00.000Z",
        completedAt: "2026-12-01T00:00:02.000Z",
      },
    ],
    gaps: [
      {
        section: "Wash Activity",
        intentId: "WASH_TRADING_DETECTION_GENERAL",
        reason: "Dry-run probe",
        timestamp: "2026-12-01T00:00:03.000Z",
      },
    ],
    events: [],
    onchainToken: {
      networkSlug: "ethereum-mainnet",
      chainId: 1,
      caip2Id: "eip155:1",
      rpcHost: "ethereum-rpc.publicnode.com",
      contractAddress: proto.primaryToken.contractAddress,
      blockNumber: 22000123n,
      observedAt: "2026-12-01T00:00:01.000Z",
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
    onchainTreasury: null,
    defillama: null,
    coingecko: null,
    supplyReconciliation: {
      authoritativeTotalSupply: new Decimal("1000000000"),
      authoritativeSource: "Mainnet RPC:viem",
      verificationStatus: "VERIFIED",
      decimals: 18,
      isProxy: false,
      proxyStandard: "NONE",
      implementationAddress: null,
      circulatingSupply: new Decimal("600000000"),
      circulatingSupplyRatioPct: new Decimal("60"),
      independentOperatorCount: 2,
      discrepancies: [
        {
          comparedSource: "CoinGecko",
          authoritativeValue: new Decimal("1000000000"),
          comparedValue: new Decimal("890000000"),
          deviationPct: new Decimal("11"),
          severity: "CONTRADICTION",
          explanation: "CoinGecko total supply deviates from Mainnet totalSupply().",
        },
      ],
    },
    washActivity: {
      subject: "Uniswap v3 (UNI)",
      verdict: "UNAVAILABLE",
      washVolumePct: null,
      riskIndicatorLevel: "LOW",
      verificationStatus: "UNAVAILABLE",
      signals: [],
      supportingCrossChecks: {
        volumeToMarketCap24hPct: new Decimal("4.25"),
        feeToVolume24hBps: new Decimal("12.5"),
        independentOperatorCount: 1,
        hasIndependentCorroboration: false,
      },
      summary: "Baseline volume check healthy.",
      disclaimer: "Risk indicator only.",
      limitations: [],
    },
    incomeStatement: {
      protocolName: "Uniswap v3",
      tokenSymbol: "UNI",
      selectedWindowDays: 30,
      computedAt: "2026-12-01T00:00:04.000Z",
      metrics: [
        {
          metricKey: "gross_protocol_fees_30d",
          metricLabel: "Gross Protocol Fees (30D)",
          value: new Decimal("52889999.210000"),
          unit: "USD",
          currency: "USD",
          windowType: "MONTHLY_30D",
          verificationStatus: "REPORTED",
          sourceClassification: "DEFILLAMA",
          definition: "Total fees paid by users over trailing 30 days.",
          formula: "sum(dailyFees[t-29..t])",
          assumptions: null,
          limitations: null,
          rawInputs: {},
        },
      ],
      series: { daily: [], weekly: [], monthly: [] },
      accountingDisclosures: ["Deterministic decimal.js math."],
    },
    evidence: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        jobId: "11111111-1111-4111-8111-111111111111",
        metricKey: "token_total_supply",
        metricName: "Token Total Supply",
        observedValue: "1000000000.000000",
        observedText: null,
        unit: "TOKENS",
        currency: null,
        dataSource: "Mainnet RPC:viem",
        telegraphIntent: null,
        providerSlug: null,
        providerName: "ethereum-rpc.publicnode.com",
        operatorHost: "ethereum-rpc.publicnode.com",
        externalRequestId: "block:22000123",
        receiptRef: "eip155:1@block:22000123",
        receiptId: null,
        requestedAt: "2026-12-01T00:00:01.000Z",
        observationPeriodStart: null,
        observationPeriodEnd: null,
        verificationStatus: "VERIFIED",
        confidenceLevel: "HIGH",
        confidenceScore: "1.0000",
        independentCorroborationCount: 1,
        limitations: null,
        rawSnapshot: { blockNumber: "22000123" },
      },
    ],
    telegraphActivity: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        jobId: "11111111-1111-4111-8111-111111111111",
        protocolName: "Uniswap v3",
        intentId: "TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL",
        idempotencyKey: "abc123",
        settlementNetwork: "eip155:11155111",
        settlementRail: "SEPOLIA_ESCROW",
        status: "DRY_RUN",
        httpStatus: 402,
        quotedUsd: "0.020000",
        billedUsd: "0.000000",
        providerSlug: null,
        operatorHost: "devnode.telegraphprotocol.com",
        receiptHash: null,
        rawReceiptHeader: null,
        parsedReceipt: null,
        requestPayload: {},
        rawResponseBody: {},
        errorMessage: "Dry-run probe",
        timestamp: "2026-12-01T00:00:03.000Z",
      },
    ],
    report: null,
    errorMessage: null,
    startedAt: "2026-12-01T00:00:00.000Z",
    completedAt: "2026-12-01T00:00:05.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("PrismaResearchPersistence", () => {
  it("correctly distinguishes configured PostgreSQL URLs from empty env", () => {
    expect(isRealDatabaseUrl(undefined)).toBe(false);
    expect(isRealDatabaseUrl("")).toBe(false);
    expect(isRealDatabaseUrl("postgresql://user:pass@ep-cool.neon.tech/neondb?sslmode=require")).toBe(true);
    expect(isRealDatabaseUrl("postgres://user:pass@db.supabase.co:5432/postgres")).toBe(true);
  });

  it("round-trips FullResearchJobState with exact decimal.js and BigInt precision", () => {
    const original = buildSampleJob();
    const serialized = serializeJobForStorage(original);
    const hydrated = deserializeJobFromStorage(serialized);

    expect(hydrated.id).toBe(original.id);
    expect(hydrated.budgetCapUsd).toBeInstanceOf(Decimal);
    expect(hydrated.budgetCapUsd.toFixed(6)).toBe("0.500000");
    expect(hydrated.totalSpentUsd.toFixed(6)).toBe("0.045000");
    expect(hydrated.onchainToken?.blockNumber).toBe(22000123n);
    expect(hydrated.onchainToken?.normalizedTotalSupply.toFixed(0)).toBe("1000000000");
    expect(hydrated.incomeStatement?.metrics[0]?.value?.toFixed(2)).toBe("52889999.21");
    expect(hydrated.supplyReconciliation?.discrepancies[0]?.deviationPct.toFixed(0)).toBe("11");
    expect(hydrated.washActivity?.supportingCrossChecks.volumeToMarketCap24hPct?.toFixed(2)).toBe("4.25");
    expect(hydrated.telegraphActivity).toHaveLength(1);
  });

  it("persists and reloads jobs and rolling 24h spend through Prisma transactions", async () => {
    const savedRows = new Map<string, { inputQueryJson: unknown; createdAt: Date }>();

    const txMock = {
      researchJob: {
        upsert: vi.fn(async ({ where, create, update }: { where: { id: string }; create: { inputQueryJson: unknown; createdAt: Date }; update: { inputQueryJson: unknown } }) => {
          const existing = savedRows.get(where.id);
          savedRows.set(where.id, {
            inputQueryJson: existing ? update.inputQueryJson : create.inputQueryJson,
            createdAt: existing?.createdAt ?? create.createdAt,
          });
          return { id: where.id };
        }),
      },
      researchTask: { upsert: vi.fn(async () => ({})) },
      evidenceRecord: { upsert: vi.fn(async () => ({})) },
      researchReport: { upsert: vi.fn(async () => ({})) },
    };

    const dbMock = {
      blockchainNetwork: {
        upsert: vi.fn(async ({ where }: { where: { caip2Id: string } }) => ({
          id: where.caip2Id === "eip155:11155111" ? "sep-uuid" : "eth-uuid",
        })),
      },
      protocol: { upsert: vi.fn(async () => ({ id: "proto-uuid" })) },
      token: { upsert: vi.fn(async () => ({ id: "token-uuid" })) },
      $transaction: vi.fn(async (fn: (tx: typeof txMock) => Promise<void>) => fn(txMock)),
      researchJob: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => savedRows.get(where.id) ?? null),
        findMany: vi.fn(async () => [...savedRows.values()]),
      },
      paymentRecord: {
        aggregate: vi.fn(async () => ({ _sum: { billedAmountUsd: "0.125000" } })),
      },
    } as unknown as PrismaClient;

    const store = new PrismaResearchPersistence(dbMock);
    const job = buildSampleJob();
    await store.saveJobSnapshot(job);

    const reloaded = await store.loadJob(job.id);
    expect(reloaded?.id).toBe(job.id);
    expect(reloaded?.incomeStatement?.metrics[0]?.value?.toFixed(2)).toBe("52889999.21");

    const list = await store.listRecentJobs(10);
    expect(list).toHaveLength(1);

    const activity = await store.listGlobalTelegraphActivity(10);
    expect(activity).toHaveLength(1);
    expect(activity[0]?.intentId).toBe("TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL");

    const spend = await store.getRolling24hSpentUsd();
    expect(spend.toFixed(6)).toBe("0.125000");
  });
});
